/* Connexion par lien Supabase. Seule la clé publique est utilisée dans le navigateur. */
var MAYND_SUPABASE_URL='https://clfsubxmwoluytkoytbw.supabase.co';
var MAYND_SUPABASE_PUBLISHABLE_KEY='sb_publishable_O3xX-RbDrAUe0UgAkmr2Bg_lizuHHLm';
var MAYND_AI_CHAT_URL=MAYND_SUPABASE_URL+'/functions/v1/ai-chat';
var MAYND_SUPABASE_CLIENT=null;
var _mayndSupabasePromise=null;
var _authPendingKey='maynd.auth.pending.v1';
var MAYND_CLOUD_STATE_FIELDS=[
  'name','birthYear','gender','profile','questionnaireDone','objAnswers',
  'cap','capMeta','capSource','objectives','principalObjectiveId','principalChanges','objectivesArchive',
  'moods','moodSeen','xp','streak','lastActiveDay','quests','questDay','challenges',
  'favorites','focus','awakeAgents','wheel',
  'pro','roadmapSigned','bilanHistory','dossier','alertes','risque','signauxConversation',
  'pasJusteTotal','joursActifs','derniereVisite','derniereVisitePrecedente'
];
var _mayndCloudUserId=null;
var _mayndCloudReady=false;
var _mayndCloudTimer=null;
var _mayndCloudFailureShown=false;
var _mayndCloudWriteQueue=Promise.resolve();

function mayndCloudSnapshot(){
  var snapshot={version:1};
  MAYND_CLOUD_STATE_FIELDS.forEach(function(key){
    if(Object.prototype.hasOwnProperty.call(state,key)) snapshot[key]=state[key];
  });
  return JSON.parse(JSON.stringify(snapshot));
}

function mayndUtf8ByteLength(text){
  var bytes=0;
  for(var i=0;i<text.length;i++){
    var code=text.charCodeAt(i);
    if(code<0x80) bytes++;
    else if(code<0x800) bytes+=2;
    else if(code>=0xD800 && code<=0xDBFF && i+1<text.length
      && text.charCodeAt(i+1)>=0xDC00 && text.charCodeAt(i+1)<=0xDFFF){
      bytes+=4;
      i++;
    }else bytes+=3;
  }
  return bytes;
}

function mayndCloudDefaults(){
  return {
    name:'',birthYear:'',gender:'n',profile:null,questionnaireDone:false,objAnswers:null,
    cap:'',capMeta:false,capSource:null,objectives:[],principalObjectiveId:null,principalChanges:[],objectivesArchive:[],
    moods:[],moodSeen:'',xp:0,streak:0,lastActiveDay:'',quests:{mood:false,chat:false,goal:false},questDay:'',
    challenges:{profile:false,objective:false},favorites:[],focus:null,awakeAgents:[],wheel:null,
    pro:{name:''},roadmapSigned:null,bilanHistory:[],dossier:{},alertes:[],risque:null,signauxConversation:[],
    pasJusteTotal:0,joursActifs:[],derniereVisite:0,derniereVisitePrecedente:0
  };
}

function reportMayndCloudError(message,error){
  console.error(message,error);
  if(_mayndCloudFailureShown) return;
  _mayndCloudFailureShown=true;
  toast('La sauvegarde en ligne a échoué. Tes changements restent sur cet appareil.');
}

async function restoreMayndCloudState(userId,previousUserId){
  _mayndCloudReady=false;
  _mayndCloudUserId=null;
  if(_mayndCloudTimer){ clearTimeout(_mayndCloudTimer); _mayndCloudTimer=null; }
  try{
    var client=await mayndSupabase();
    if(!client || typeof client.from!=='function') return false;
    var result=await client.from('maynd_user_state').select('state').eq('user_id',userId).maybeSingle();
    if(result.error) throw result.error;
    var stored=result.data&&result.data.state;
    if(stored && typeof stored==='object' && !Array.isArray(stored)){
      var defaults=mayndCloudDefaults();
      MAYND_CLOUD_STATE_FIELDS.forEach(function(key){
        state[key]=Object.prototype.hasOwnProperty.call(stored,key)?stored[key]:defaults[key];
      });
    }else if(previousUserId && previousUserId!==userId){
      var clean=mayndCloudDefaults();
      MAYND_CLOUD_STATE_FIELDS.forEach(function(key){ state[key]=clean[key]; });
      toast('Un nouvel espace de sauvegarde est créé pour ce compte. Les données de l’autre compte ne sont pas transférées.');
    }
    _mayndCloudUserId=userId;
    _mayndCloudReady=true;
    _mayndCloudFailureShown=false;
    return true;
  }catch(error){
    _mayndCloudUserId=null;
    reportMayndCloudError('Impossible de charger la sauvegarde MAYND du compte.',error);
    return false;
  }
}

function queueMayndCloudSave(){
  if(!_mayndCloudReady || !_mayndCloudUserId || !state.account || state.account.id!==_mayndCloudUserId) return;
  if(_mayndCloudTimer) clearTimeout(_mayndCloudTimer);
  var userId=_mayndCloudUserId;
  var snapshot,serialized;
  try{
    snapshot=mayndCloudSnapshot();
    serialized=JSON.stringify(snapshot);
  }catch(error){
    reportMayndCloudError('La sauvegarde MAYND ne peut pas être préparée.',error);
    return;
  }
  if(mayndUtf8ByteLength(serialized)>900000){
    reportMayndCloudError('La sauvegarde MAYND dépasse la taille autorisée.',new Error('État utilisateur supérieur à 900 Ko.'));
    return;
  }
  _mayndCloudTimer=setTimeout(function(){
    _mayndCloudTimer=null;
    _mayndCloudWriteQueue=_mayndCloudWriteQueue.catch(function(){}).then(async function(){
      if(!_mayndCloudReady || _mayndCloudUserId!==userId || !state.account || state.account.id!==userId) return;
      var client=await mayndSupabase();
      var sessionResult=await client.auth.getSession();
      if(sessionResult.error) throw sessionResult.error;
      var session=sessionResult.data&&sessionResult.data.session;
      if(!session || !session.user || session.user.id!==userId) throw new Error('La session active ne correspond pas au compte à sauvegarder.');
      var result=await client.from('maynd_user_state').upsert({
        user_id:userId,
        state:snapshot,
        updated_at:new Date().toISOString()
      },{onConflict:'user_id'});
      if(result.error) throw result.error;
      _mayndCloudFailureShown=false;
    }).catch(function(error){
      reportMayndCloudError('Impossible d’enregistrer la sauvegarde MAYND du compte.',error);
    });
  },300);
}

var _persistBeforeMayndCloud=persist;
window.persist=function(){
  var result=_persistBeforeMayndCloud.apply(this,arguments);
  queueMayndCloudSave();
  return result;
};

function clearAuthPending(){
  try{ localStorage.removeItem(_authPendingKey); }
  catch(err){ console.error('Impossible d’effacer la demande de connexion enregistrée.',err); }
}

function mayndSupabase(){
  if(MAYND_SUPABASE_CLIENT) return Promise.resolve(MAYND_SUPABASE_CLIENT);
  if(!_mayndSupabasePromise){
    _mayndSupabasePromise=import('https://esm.sh/@supabase/supabase-js@2')
      .then(function(mod){
        if(!mod || typeof mod.createClient!=='function') throw new Error('La bibliothèque de connexion ne s’est pas chargée.');
        MAYND_SUPABASE_CLIENT=mod.createClient(MAYND_SUPABASE_URL,MAYND_SUPABASE_PUBLISHABLE_KEY);
        return MAYND_SUPABASE_CLIENT;
      })
      .catch(function(err){ _mayndSupabasePromise=null; throw err; });
  }
  return _mayndSupabasePromise;
}

function authPending(){
  var raw;
  try{
    raw=localStorage.getItem(_authPendingKey);
  }catch(err){
    console.error('Impossible de lire la demande de connexion en attente.',err);
    return null;
  }
  if(!raw) return null;
  var pending;
  try{ pending=JSON.parse(raw); }
  catch(err){
    console.error('La demande de connexion enregistrée est illisible.',err);
    clearAuthPending();
    return null;
  }
  if(!pending || typeof pending.email!=='string' || !Number.isFinite(pending.createdAt)
    || !['signup','login'].includes(pending.mode) || Date.now()-pending.createdAt>60*60*1000){
    clearAuthPending();
    return null;
  }
  return pending;
}

async function demarrerSessionDecouverte(){
  var client=await mayndSupabase();
  var sessionResult=await client.auth.getSession();
  if(sessionResult.error) throw sessionResult.error;
  var session=sessionResult.data&&sessionResult.data.session;
  if(session&&session.user) return session.user;
  var result=await client.auth.signInAnonymously();
  if(result.error) throw result.error;
  if(!result.data||!result.data.user||!result.data.session){
    throw new Error('Supabase n’a pas créé de session de découverte.');
  }
  return result.data.user;
}

function afficherErreurDecouverte(error){
  console.error('Impossible de démarrer la session de découverte.',error);
  var status=$('ob-welcome-status');
  if(!status) return;
  status.textContent=/anonymous|disabled|not enabled/i.test(String(error&&error.message||''))
    ?'La découverte sans compte n’est pas encore activée dans Supabase. Choisis « Créer un compte » pour continuer.'
    :'La connexion n’a pas pu démarrer. Vérifie ta connexion ou crée un compte pour continuer.';
  status.classList.add('show');
}

async function obCommencer(){
  var button=document.querySelector('#ob-welcome [data-guest-start]');
  var status=$('ob-welcome-status');
  if(status){ status.textContent=''; status.classList.remove('show'); }
  if(button){ button.disabled=true; button.textContent='Préparation…'; }
  try{
    var previousUserId=state.account&&state.account.id;
    var user=await demarrerSessionDecouverte();
    await restoreMayndCloudState(user.id,previousUserId);
    state.account={id:user.id,email:user.email||'',anonymous:!!user.is_anonymous};
    actualiserBoutonInscription();
    state.entreeConversation=true;
    state.discoveryTunnel=true;
    state.moodSeen=todayKey();
    persist();
    $('onboarding').classList.remove('done');
    $('onboarding').classList.add('reopened');
    $('ob-firstname-input').value=state.name||'';
    obValidateName();
    obShow('ob-firstname');
  }catch(error){
    afficherErreurDecouverte(error);
  }finally{
    if(button){ button.disabled=false; button.textContent='Essayer d’abord'; }
  }
}

async function sendMayndMagicLink(email,mode){
  var cleanEmail=String(email||'').trim().toLowerCase();
  var status=$(mode==='signup'?'ob-signup-status':'ob-login-status');
  var button=$(mode==='signup'?'ob-signup-submit':'ob-login-submit');
  function showStatus(message){
    if(!status) return;
    status.textContent=message;
    status.classList.toggle('show',!!message);
  }
  showStatus('');
  if(!/.+@.+\..+/.test(cleanEmail)){ showStatus('Renseigne une adresse courriel valide.'); return false; }
  if(mode==='signup' && !_cgu){ showStatus('Accepte les conditions pour continuer.'); return false; }
  var initialLabel=button?button.textContent:'';
  if(button){ button.disabled=true; button.textContent='Envoi en cours…'; }
  try{
    var client=await mayndSupabase();
    var sessionResult=await client.auth.getSession();
    if(sessionResult.error) throw sessionResult.error;
    var session=sessionResult.data&&sessionResult.data.session;
    var guestUpgrade=mode==='signup'&&session&&session.user&&session.user.is_anonymous;
    var result=guestUpgrade
      ? await client.auth.updateUser({email:cleanEmail})
      : await client.auth.signInWithOtp({
          email:cleanEmail,
          options:{
            emailRedirectTo:window.location.origin+window.location.pathname,
            shouldCreateUser:mode==='signup'
          }
        });
    if(result.error) throw result.error;
    localStorage.setItem(_authPendingKey,JSON.stringify({
      email:cleanEmail,
      mode:mode,
      compact:mode==='signup' && !!_obCompact,
      guestUpgrade:!!guestUpgrade,
      userId:guestUpgrade?session.user.id:null,
      createdAt:Date.now()
    }));
    var sentTitle=$('ob-email-sent-title');
    var sentCopy=$('ob-email-sent-copy');
    if(guestUpgrade){
      if(sentTitle) sentTitle.textContent='Confirme ton adresse courriel';
      if(sentCopy) sentCopy.innerHTML='Nous avons envoyé un lien à <strong id="ob-email-sent-address"></strong>. Ouvre-le dans ce navigateur pour garder ton compte et ton fil.';
    }else{
      if(sentTitle) sentTitle.textContent='Vérifie ta boîte courriel';
      if(sentCopy) sentCopy.innerHTML='Nous avons envoyé un lien de connexion à <strong id="ob-email-sent-address"></strong>. Ouvre-le dans ce navigateur pour continuer.';
    }
    $('ob-email-sent-address').textContent=cleanEmail;
    obShow('ob-email-sent');
    return true;
  }catch(err){
    console.error('Échec de l’envoi du lien de connexion Supabase.',err);
    var message=String(err && err.message || '');
    if(/signups not allowed for otp/i.test(message)){
      showStatus(mode==='login'
        ?'Aucun compte ne semble associé à cette adresse. Si c’est ta première connexion, choisis « Créer un compte ».'
        :'Supabase refuse la création de compte par courriel. Vérifie que les inscriptions sont autorisées dans les réglages du projet.');
    }else if(/already registered|already been registered|user already exists/i.test(message)){
      showStatus('Cette adresse est déjà associée à un compte. Utilise « J’ai déjà un compte » pour te connecter.');
    }else{
      showStatus('Le lien n’a pas pu être envoyé. Vérifie les réglages de courriel Supabase et réessaie.');
    }
    return false;
  }finally{
    if(button){ button.disabled=false; button.textContent=initialLabel; }
  }
}

function cleanAuthEmail(email){ return String(email||'').trim().toLowerCase(); }
function showAuthStatus(id,message){
  var status=$(id);
  if(!status) return;
  status.textContent=message;
  status.classList.toggle('show',!!message);
}
function pendingAuth(email,mode,extra){
  var pending=Object.assign({
    email:email,
    mode:mode,
    compact:mode==='signup' && !!_obCompact,
    guestUpgrade:false,
    userId:null,
    createdAt:Date.now()
  },extra||{});
  localStorage.setItem(_authPendingKey,JSON.stringify(pending));
  return pending;
}
window.obSignupWithPassword=async function(){
  var email=cleanAuthEmail($('ob-email').value);
  var password=String($('ob-signup-password').value||'');
  var button=$('ob-signup-password-submit');
  showAuthStatus('ob-signup-status','');
  if(!/.+@.+\..+/.test(email)){ showAuthStatus('ob-signup-status','Renseigne une adresse courriel valide.'); return false; }
  if(password.length<8){ showAuthStatus('ob-signup-status','Choisis un mot de passe d’au moins 8 caractères.'); return false; }
  if(!_cgu){ showAuthStatus('ob-signup-status','Accepte les conditions pour continuer.'); return false; }
  var label=button?button.textContent:'';
  if(button){ button.disabled=true; button.textContent='Création en cours…'; }
  try{
    var client=await mayndSupabase();
    var sessionResult=await client.auth.getSession();
    if(sessionResult.error) throw sessionResult.error;
    var session=sessionResult.data&&sessionResult.data.session;
    var guestUpgrade=session&&session.user&&session.user.is_anonymous;
    var result=guestUpgrade
      ? await client.auth.updateUser({email:email,password:password})
      : await client.auth.signUp({
          email:email,
          password:password,
          options:{emailRedirectTo:window.location.origin+window.location.pathname}
        });
    if(result.error) throw result.error;
    var pending=pendingAuth(email,'signup',{
      passwordSignup:true,
      guestUpgrade:!!guestUpgrade,
      userId:guestUpgrade?session.user.id:null
    });
    $('ob-email-sent-title').textContent=guestUpgrade?'Confirme ton adresse courriel':'Vérifie ta boîte courriel';
    $('ob-email-sent-copy').innerHTML=guestUpgrade
      ?'Nous avons envoyé un lien à <strong id="ob-email-sent-address"></strong>. Ouvre-le dans ce navigateur pour garder ton compte et ton fil.'
      :'Nous avons envoyé un lien de confirmation à <strong id="ob-email-sent-address"></strong>. Ouvre-le dans ce navigateur pour terminer la création de ton compte.';
    $('ob-email-sent-address').textContent=email;
    var createdUser=result.data&&result.data.user;
    var createdSession=result.data&&result.data.session;
    if(!guestUpgrade&&createdSession&&createdUser){
      finaliserConnexionMaynd(createdUser,pending);
      return true;
    }
    obShow('ob-email-sent');
    return true;
  }catch(error){
    console.error('Échec de la création du compte avec mot de passe.',error);
    var message=String(error&&error.message||'');
    showAuthStatus('ob-signup-status',/already registered|already been registered|user already exists/i.test(message)
      ?'Cette adresse est déjà associée à un compte. Connecte-toi ou utilise la connexion par lien.'
      :'Le compte n’a pas pu être créé. Vérifie les réglages d’authentification Supabase et réessaie.');
    return false;
  }finally{
    if(button){ button.disabled=false; button.textContent=label; }
  }
};

window.obLoginWithPassword=async function(){
  var email=cleanAuthEmail($('ob-login-email').value);
  var password=String($('ob-login-password').value||'');
  var button=$('ob-login-password-submit');
  showAuthStatus('ob-login-status','');
  if(!/.+@.+\..+/.test(email)){ showAuthStatus('ob-login-status','Renseigne une adresse courriel valide.'); return false; }
  if(!password){ showAuthStatus('ob-login-status','Saisis ton mot de passe.'); return false; }
  var label=button?button.textContent:'';
  if(button){ button.disabled=true; button.textContent='Connexion…'; }
  try{
    var client=await mayndSupabase();
    var result=await client.auth.signInWithPassword({email:email,password:password});
    if(result.error) throw result.error;
    if(!result.data||!result.data.user) throw new Error('La réponse de connexion ne contient pas de compte.');
    finaliserConnexionMaynd(result.data.user,null);
    return true;
  }catch(error){
    console.error('Échec de la connexion avec mot de passe.',error);
    showAuthStatus('ob-login-status','Adresse courriel ou mot de passe incorrect. Tu peux aussi recevoir un lien de connexion.');
    return false;
  }finally{
    if(button){ button.disabled=false; button.textContent=label; }
  }
};

window.obForgotPassword=async function(){
  var email=cleanAuthEmail($('ob-login-email').value);
  showAuthStatus('ob-login-status','');
  if(!/.+@.+\..+/.test(email)){ showAuthStatus('ob-login-status','Renseigne ton adresse courriel avant de demander la réinitialisation.'); return false; }
  try{
    var client=await mayndSupabase();
    var result=await client.auth.resetPasswordForEmail(email,{
      redirectTo:window.location.origin+window.location.pathname
    });
    if(result.error) throw result.error;
    showAuthStatus('ob-login-status','Si un compte correspond à cette adresse, un lien de réinitialisation vient d’être envoyé.');
    return true;
  }catch(error){
    console.error('Échec de l’envoi du lien de réinitialisation.',error);
    showAuthStatus('ob-login-status','Le lien de réinitialisation n’a pas pu être envoyé. Vérifie ta connexion et les réglages de courriel Supabase.');
    return false;
  }
};

window.obSetNewPassword=async function(){
  var password=String($('ob-reset-password-input').value||'');
  var button=$('ob-reset-password-submit');
  showAuthStatus('ob-reset-password-status','');
  if(password.length<8){ showAuthStatus('ob-reset-password-status','Choisis un mot de passe d’au moins 8 caractères.'); return false; }
  var label=button?button.textContent:'';
  if(button){ button.disabled=true; button.textContent='Enregistrement…'; }
  try{
    var client=await mayndSupabase();
    var result=await client.auth.updateUser({password:password});
    if(result.error) throw result.error;
    history.replaceState(null,'',window.location.pathname+window.location.search);
    if(!result.data||!result.data.user) throw new Error('La mise à jour ne contient pas de compte.');
    var user=result.data.user;
    if(!user.id||!user.email||user.is_anonymous) throw new Error('La session de réinitialisation ne contient pas un compte valide.');
    state.account={id:user.id,email:user.email,anonymous:false};
    persist();
    clearAuthPending();
    enterApp(false);
    toast('Ton mot de passe a été modifié.');
    return true;
  }catch(error){
    console.error('Échec de la mise à jour du mot de passe.',error);
    showAuthStatus('ob-reset-password-status','Le mot de passe n’a pas pu être modifié. Le lien a peut-être expiré ; demande-en un nouveau.');
    return false;
  }finally{
    if(button){ button.disabled=false; button.textContent=label; }
  }
};

window.obLogoutMaynd=async function(){
  if(!window.confirm('La déconnexion effacera les conversations et les données MAYND enregistrées sur cet appareil. Ton compte restera actif. Continuer ?')) return false;
  try{
    var client=await mayndSupabase();
    var result=await client.auth.signOut();
    if(result.error) throw result.error;
    clearAuthPending();
    resetAll();
    $('onboarding').classList.remove('done','reopened');
    obShow('ob-welcome');
    obPlanList();
    return true;
  }catch(error){
    console.error('Échec de la déconnexion Supabase.',error);
    toast('La déconnexion a échoué. Tes données sur cet appareil ont été conservées.');
    return false;
  }
};

window.obSignupNext=function(){
  return sendMayndMagicLink($('ob-email').value,'signup');
};
window.obLoginSendLink=function(){
  return sendMayndMagicLink($('ob-login-email').value,'login');
};
window.obResendLink=function(){
  var pending=authPending();
  if(!pending){ toast('Le lien a expiré. Recommence avec ton adresse courriel.'); obShow('ob-signup'); return Promise.resolve(false); }
  return sendMayndMagicLink(pending.email,pending.mode);
};

var _openInscriptionSupabase=openInscription;
window.openInscription=function(){
  _cgu=false;
  var consent=$('ob-cgu');
  if(consent) consent.classList.remove('on');
  var result=_openInscriptionSupabase.apply(this,arguments);
  obShow('ob-signup');
  return result;
};

function actualiserBoutonInscription(){
  var button=document.querySelector('.ob-reopen-btn');
  if(button) button.classList.toggle('is-hidden',!!(state.account&&state.account.id&&!state.account.anonymous));
}

function finaliserConnexionMaynd(user,pending){
  if(!user || !user.id || (!user.email&&!user.is_anonymous)) throw new Error('La session de connexion ne contient pas de compte valide.');
  if(pending&&pending.guestUpgrade&&pending.userId!==user.id) throw new Error('La confirmation ne correspond pas au compte de découverte. La session et le fil sont conservés.');
  var metadata=user.user_metadata||{};
  if(!state.name&&typeof metadata.maynd_name==='string') state.name=metadata.maynd_name;
  var birthYear=Number(metadata.maynd_birth_year);
  if(!state.birthYear&&Number.isInteger(birthYear)&&birthYear>=1900&&birthYear<=new Date().getFullYear()-16) state.birthYear=birthYear;
  state.account={id:user.id,email:user.email||'',anonymous:!!user.is_anonymous};
  actualiserBoutonInscription();
  persist();
  if(!user.is_anonymous) clearAuthPending();
  if(user.is_anonymous){
    if(pending&&pending.guestUpgrade){
      $('onboarding').classList.remove('done');
      $('onboarding').classList.add('reopened');
      $('ob-email-sent-title').textContent='Confirme ton adresse courriel';
      $('ob-email-sent-copy').innerHTML='Nous avons envoyé un lien à <strong id="ob-email-sent-address"></strong>. Ouvre-le dans ce navigateur pour garder ton compte et ton fil.';
      $('ob-email-sent-address').textContent=pending.email;
      obShow('ob-email-sent');
      return;
    }
    if(state.onboarded){
      $('onboarding').classList.add('done');
      initRenders();
      showTab('accueil');
    }
    return;
  }
  if(pending && pending.mode==='signup'){
    _obCompact=!!pending.compact;
    $('onboarding').classList.remove('done');
    $('onboarding').classList.add('reopened');
    obShow('ob-firstname');
    return;
  }
  if(state.onboarded){
    $('onboarding').classList.add('done');
    initRenders();
    showTab('accueil');
    return;
  }
  enterApp(false);
}

function traiterErreurRetourSupabase(){
  var params=new URLSearchParams(window.location.hash.replace(/^#/,''));
  var errorCode=params.get('error_code');
  var error=params.get('error');
  if(!errorCode && !error) return false;
  history.replaceState(null,'',window.location.pathname+window.location.search);
  $('onboarding').classList.remove('done');
  $('onboarding').classList.add('reopened');
  var pending=authPending();
  if(pending){
    $('ob-email-sent-address').textContent=pending.email;
    var status=$('ob-email-sent-status');
    status.textContent='Ce lien a expiré ou a déjà été utilisé. Demande-en un nouveau pour te connecter.';
    status.classList.add('show');
    obShow('ob-email-sent');
  }else{
    $('ob-signup-status').textContent='Le lien de connexion a expiré ou a déjà été utilisé. Saisis ton adresse pour en recevoir un nouveau.';
    $('ob-signup-status').classList.add('show');
    obShow('ob-signup');
  }
  return true;
}

async function reprendreConnexionMaynd(){
  if(traiterErreurRetourSupabase()) return;
  var pending=authPending();
  var hashParams=new URLSearchParams(window.location.hash.replace(/^#/,'')); 
  var recovering=hashParams.get('type')==='recovery';
  if(recovering){
    try{
      var recoveryClient=await mayndSupabase();
      var recoverySession=await recoveryClient.auth.getSession();
      if(recoverySession.error) throw recoverySession.error;
      if(!recoverySession.data||!recoverySession.data.session) throw new Error('La session de réinitialisation est absente.');
      obShow('ob-reset-password');
      return;
    }catch(error){
      console.error('Impossible de reprendre la réinitialisation du mot de passe.',error);
      showAuthStatus('ob-login-status','Le lien de réinitialisation a expiré. Demande-en un nouveau.');
      obShow('ob-login');
      return;
    }
  }
  var hasCallback=window.location.hash.indexOf('access_token=')>=0 || new URLSearchParams(window.location.search).has('code');
  if(!pending && !hasCallback && !(state.account && state.account.id)) return;
  try{
    var client=await mayndSupabase();
    var result=await client.auth.getSession();
    if(result.error) throw result.error;
    var session=result.data && result.data.session;
    if(session && session.user){
      var previousUserId=state.account&&state.account.id;
      await restoreMayndCloudState(session.user.id,previousUserId);
      finaliserConnexionMaynd(session.user,pending);
      if(hasCallback) history.replaceState(null,'',window.location.pathname);
      return;
    }
    if(hasCallback) throw new Error('Le lien est expiré ou a déjà été utilisé.');
  }catch(err){
    console.error('Échec de la reprise de session Supabase.',err);
    if(pending || hasCallback) toast('La connexion n’a pas abouti. Demande un nouveau lien et réessaie.');
  }
}

document.querySelectorAll('#ob-signup .ob-social, #ob-signup .ob-or').forEach(function(el){ el.style.display='none'; });
async function callMayndAI(system, messages, maxTokens, opts, forcedProvider){
  opts=opts||{};
  var client=await mayndSupabase();
  var sessionResult=await client.auth.getSession();
  if(sessionResult.error) throw sessionResult.error;
  var session=sessionResult.data&&sessionResult.data.session;
  if(!session||!session.access_token){
    var authError=new Error('Connecte-toi pour continuer.');
    authError.status=401;
    authError.body={error:authError.message,code:'AUTH_REQUIRED'};
    throw authError;
  }

  var provider=forcedProvider||(state.provider==='deepseek'?'deepseek':'anthropic');
  var requestedModel=opts.model||state.model;
  var model=provider==='deepseek'
    ? modeleDeepSeek(requestedModel)
    : (MODELES_MIGRES[requestedModel]||requestedModel);
  var tokens=Number.isInteger(maxTokens)&&maxTokens>0?maxTokens:1200;
  var response=await fetch(MAYND_AI_CHAT_URL,{
    method:'POST',
    headers:{
      'content-type':'application/json',
      apikey:MAYND_SUPABASE_PUBLISHABLE_KEY,
      authorization:'Bearer '+session.access_token
    },
    body:JSON.stringify({
      provider:provider,
      model:model,
      operation:opts.operation==='analysis'?'analysis':'reply',
      max_tokens:tokens,
      effort:opts.effort,
      system:system,
      messages:messages
    })
  });
  var data;
  try{ data=await response.json(); }
  catch(error){ data=null; }
  if(!response.ok){
    var message=data&&typeof data.error==='string'?data.error:'Le service de conversation est indisponible.';
    var requestError=new Error(message);
    requestError.status=response.status;
    requestError.body=data;
    throw requestError;
  }
  if(!data||typeof data.text!=='string'||!data.text.trim()){
    throw new Error('Le service de conversation a renvoyé une réponse illisible.');
  }
  return data.text.trim();
}

async function callClaude(system, messages, maxTokens, opts){
  return callMayndAI(system,messages,maxTokens,opts);
}
async function callDeepSeek(system, messages, maxTokens, opts){
  return callMayndAI(system,messages,maxTokens,opts,'deepseek');
}
function setProvider(provider){
  if(provider!=='anthropic'&&provider!=='deepseek') return;
  state.provider=provider;
  state.aiRelayProviderChosen=true;
  state.model=provider==='deepseek'?'deepseek-flash':'claude-sonnet-5-5';
  persist();
  renderProfile();
}

var _loadStateBeforeRelayDefaults=loadState;
window.loadState=function(){
  var result=_loadStateBeforeRelayDefaults.apply(this,arguments);
  if(!state.aiRelayProviderChosen){
    state.provider='deepseek';
    state.model='deepseek-flash';
    state.aiRelayProviderChosen=true;
  }
  if(Object.prototype.hasOwnProperty.call(state,'apiKey')) delete state.apiKey;
  if(Object.prototype.hasOwnProperty.call(state,'apiKeys')) delete state.apiKeys;
  persist();
  return result;
};

var _saveFirstnameBeforeDiscoveryTunnel=obSaveFirstname;
window.obSaveFirstname=function(){
  if(state.discoveryTunnel){
    var name=String($('ob-firstname-input').value||'').trim();
    if(!name) return;
    state.name=name;
    persist();
    startObrient();
    return;
  }
  return _saveFirstnameBeforeDiscoveryTunnel.apply(this,arguments);
};

var _closeObjectiveBeforeDiscoveryTunnel=objqClose;
window.objqClose=function(){
  var result=_closeObjectiveBeforeDiscoveryTunnel.apply(this,arguments);
  if(state.discoveryTunnel) obShow('ob-firstname');
  return result;
};

var _objectiveAfterDiscoveryTunnel=objqAfter;
window.objqAfter=function(){
  var result=_objectiveAfterDiscoveryTunnel.apply(this,arguments);
  if(state.discoveryTunnel){
    state.discoveryTunnel=false;
    persist();
    enterApp(false);
    openMia();
  }
  return result;
};

var _saveFirstnameWithAccountProfile=window.obSaveFirstname;
window.obSaveFirstname=async function(){
  var result=_saveFirstnameWithAccountProfile.apply(this,arguments);
  if(!state.account||!state.account.id||state.account.anonymous||!state.name) return result;
  try{
    var client=await mayndSupabase();
    var update=await client.auth.updateUser({
      data:{
        maynd_name:state.name,
        maynd_birth_year:Number(state.birthYear)||null
      }
    });
    if(update.error) throw update.error;
    return result;
  }catch(error){
    console.error('Impossible d’enregistrer le prénom et l’année de naissance du compte.',error);
    toast('Le profil n’a pas pu être synchronisé. Tu peux réessayer depuis Présente-toi.');
    return result;
  }
};

function bindAuthEnterKey(inputId,action,focusId){
  var input=$(inputId);
  if(!input) return;
  input.addEventListener('keydown',function(event){
    if(event.key!=='Enter') return;
    event.preventDefault();
    if(focusId){ var target=$(focusId); if(target) target.focus(); return; }
    action();
  });
}
bindAuthEnterKey('ob-signup-password',window.obSignupWithPassword);
bindAuthEnterKey('ob-login-email',null,'ob-login-password');
bindAuthEnterKey('ob-login-password',window.obLoginWithPassword);
bindAuthEnterKey('ob-reset-password-input',window.obSetNewPassword);

var _openUpsellWithDailyLimit=openUpsell;
window.openUpsell=function(reason, id){
  if(reason==='limit'){
    toast('Tes cinq réponses gratuites du jour sont utilisées. Elles reviennent demain.');
    return;
  }
  return _openUpsellWithDailyLimit.apply(this,arguments);
};

function finGratuitEl(m, i){
  var d=document.createElement('div');
  d.className='chat-carte doux';
  d.innerHTML='<div class="cc-x">Tes cinq messages gratuits d’aujourd’hui sont utilisés. Ils reviennent demain.'
    +(state.account&&state.account.anonymous?' Tu peux créer un compte pour garder ce fil sans remettre le compteur à zéro.':' Reviens demain pour continuer cette discussion.')
    +'</div>'
    +(state.account&&state.account.anonymous?'<button class="cc-b" onclick="gardeFilCreer('+i+')">Créer mon compte pour garder le fil</button>':'');
  return d;
}

var _initBeforeMayndCloudResume=init;
window.init=function(){
  var result=_initBeforeMayndCloudResume.apply(this,arguments);
  actualiserBoutonInscription();
  reprendreConnexionMaynd();
  return result;
};

actualiserBoutonInscription();
reprendreConnexionMaynd();

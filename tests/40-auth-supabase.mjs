import { JSDOM } from 'jsdom';
import fs from 'fs';

const html=fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost:5173/'});
const w=dom.window;
w.fetch=()=>Promise.resolve({ok:true,json:()=>Promise.resolve({content:[]})});
w.scrollTo=()=>{};
await new Promise(resolve=>setTimeout(resolve,40));

let pass=0,fail=0;
const ok=(condition,name)=>{ condition?pass++:(fail++,console.log('  ✗ '+name)); };
const calls=[];
let session=null;
const guestUser={id:'guest-user',email:null,is_anonymous:true};
w.MAYND_SUPABASE_CLIENT={
  auth:{
    signInWithOtp:async args=>{ calls.push(args); return {error:null}; },
    getSession:async()=>({data:{session},error:null}),
    signInAnonymously:async()=>{
      session={access_token:'guest-token',user:guestUser};
      return {data:{session,user:guestUser},error:null};
    },
    updateUser:async args=>{
      calls.push({updateUser:args});
      return {data:{user:{id:guestUser.id,email:args.email,is_anonymous:false}},error:null};
    }
  }
};

w.obShow('ob-signup');
ok([...w.$('ob-welcome').querySelectorAll('button')].some(button=>/Créer un compte/.test(button.textContent)),'création de compte accessible depuis l’accueil');
w.$('ob-email').value='  Testeur@exemple.fr ';
w.obToggleCgu();
const signupSent=await w.obSignupNext();
ok(signupSent,'le lien de création est envoyé');
ok(calls[0].email==='testeur@exemple.fr' && calls[0].options.shouldCreateUser===true,'création réservée au parcours d’inscription');
ok(calls[0].options.emailRedirectTo==='http://localhost:5173/','retour configuré vers l’aperçu local');
ok(w.$('ob-email-sent').classList.contains('on'),'confirmation d’envoi affichée');
ok(!w.eval('state.account'),'aucun compte local avant validation du lien');

w.finaliserConnexionMaynd({id:'test-user',email:'testeur@exemple.fr'},{mode:'signup',compact:false});
ok(w.eval('state.account.id')==='test-user','compte enregistré après validation du lien');
ok(w.$('tab-accueil').querySelector('.ob-reopen-btn').classList.contains('is-hidden'),'le bouton inscription disparaît une fois le compte créé');
ok(w.$('ob-firstname').classList.contains('on'),'inscription reprise après validation');

w.obShow('ob-login');
w.$('ob-login-email').value='testeur@exemple.fr';
const loginSent=await w.obLoginSendLink();
ok(loginSent && calls[1].options.shouldCreateUser===false,'connexion réservée aux comptes existants');

w.MAYND_SUPABASE_CLIENT.auth.signInWithOtp=async()=>({error:new Error('Signups not allowed for otp')});
w.$('ob-login-email').value='nouveau@exemple.fr';
const failedLogin=await w.obLoginSendLink();
ok(!failedLogin && w.$('ob-login-status').classList.contains('show'),'échec de connexion affiché sans disparaître');
ok(/Si c’est ta première connexion, choisis « Créer un compte »/.test(w.$('ob-login-status').textContent),'échec de connexion distingue un compte à créer');
ok(!!w.$('ob-login').querySelector('button[onclick="openInscription()"]'),'l’écran de connexion propose de créer un compte');

await w.obShow('ob-welcome');
await w.obCommencer();
ok(w.eval('state.account.anonymous')&&w.eval('state.account.id')==='guest-user','essayer sans compte crée une session anonyme');
ok(!w.$('tab-accueil').querySelector('.ob-reopen-btn').classList.contains('is-hidden'),'le bouton inscription reste visible pour un compte de découverte');
ok(w.$('ob-firstname').classList.contains('on')&&!w.$('onboarding').classList.contains('done'),'la découverte commence par la présentation');
ok(w.eval('state.discoveryTunnel')===true,'le tunnel reste actif avant la présentation de l’objectif');

w.eval('_obCompact=true; state.freeCount=4');
w.openInscription();
ok(w.$('ob-signup').classList.contains('on'),'le lien inscription ouvre directement la création de compte');
w.$('ob-email').value='  Garder@exemple.fr ';
w.obToggleCgu();
const guestSignup=await w.obSignupNext();
const guestPending=JSON.parse(w.localStorage.getItem('maynd.auth.pending.v1'));
ok(guestSignup&&calls.some(call=>call.updateUser&&call.updateUser.email==='garder@exemple.fr'),'la création rattache le courriel au compte anonyme');
ok(guestPending.guestUpgrade&&guestPending.userId==='guest-user','la confirmation conserve l’identifiant du compte invité');
ok(/garder ton compte et ton fil/.test(w.$('ob-email-sent-copy').textContent),'l’écran explique que le lien conserve le fil');
w.finaliserConnexionMaynd(guestUser,guestPending);
ok(!!w.localStorage.getItem('maynd.auth.pending.v1'),'un rechargement avant confirmation conserve la demande de rattachement');
ok(w.$('ob-email-sent').classList.contains('on'),'après rechargement, le rappel de confirmation reste visible');
const limitCard=w.finGratuitEl({finGratuit:true},3);
ok(/Créer mon compte pour garder le fil/.test(limitCard.textContent),'à la limite, le compte peut être créé pour garder le fil');
w.finaliserConnexionMaynd({id:'guest-user',email:'garder@exemple.fr',is_anonymous:false},guestPending);
ok(w.eval('state.account.id')==='guest-user'&&w.eval('state.account.email')==='garder@exemple.fr','la conversion conserve le même compte serveur');
ok(w.eval('state.freeCount')===4,'la conversion ne remet pas le compteur quotidien à zéro');

w.localStorage.setItem('maynd.auth.pending.v1',JSON.stringify({
  email:'testeur@exemple.fr',mode:'signup',compact:false,createdAt:Date.now()
}));
w.history.replaceState(null,'','#error=access_denied&error_code=otp_expired');
ok(w.traiterErreurRetourSupabase(),'retour Supabase expiré reconnu');
ok(w.$('ob-email-sent').classList.contains('on'),'le lien expiré affiche l’écran de renvoi');
ok(/a expiré ou a déjà été utilisé/.test(w.$('ob-email-sent-status').textContent),'explication d’expiration affichée');
ok(w.location.hash==='','les paramètres d’erreur sont retirés de l’adresse');

const passwordDom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost:5173/'});
const wp=passwordDom.window;
wp.fetch=()=>Promise.resolve({ok:true,json:()=>Promise.resolve({content:[]})});
wp.scrollTo=()=>{};
await new Promise(resolve=>setTimeout(resolve,40));
const passwordCalls={signup:null,login:null,reset:null,update:null,signOut:0};
let passwordLoginCount=0;
let passwordSession=null;
wp.MAYND_SUPABASE_CLIENT={auth:{
  getSession:async()=>({data:{session:passwordSession},error:null}),
  signOut:async()=>{ passwordCalls.signOut++; passwordSession=null; return {error:null}; },
  signUp:async args=>{
    passwordCalls.signup=args;
    return {data:{user:{id:'password-user',email:args.email,is_anonymous:false},session:null},error:null};
  },
  signInWithPassword:async args=>{
    passwordLoginCount++;
    passwordCalls.login=args;
    if(args.password==='bad') return {data:{user:null,session:null},error:new Error('Invalid login credentials')};
    return {data:{user:{id:'password-user',email:args.email,is_anonymous:false},session:{access_token:'password-token'}},error:null};
  },
  resetPasswordForEmail:async(email,options)=>{
    passwordCalls.reset={email,options};
    return {data:{},error:null};
  },
  updateUser:async args=>{
    passwordCalls.update=args;
    const id=passwordSession&&passwordSession.user&&passwordSession.user.is_anonymous?'guest-password-user':'password-user';
    return {data:{user:{id,email:args.email||'testeur@exemple.fr',is_anonymous:false,user_metadata:args.data||{}}},error:null};
  }
}};
wp.obShow('ob-signup');
wp.$('ob-email').value='  MotDePasse@exemple.fr ';
wp.$('ob-signup-password').value='motdepasse-test-8';
wp.obToggleCgu();
ok(await wp.obSignupWithPassword(),'création de compte avec mot de passe acceptée');
ok(passwordCalls.signup.email==='motdepasse@exemple.fr'&&passwordCalls.signup.password==='motdepasse-test-8','inscription transmise à Supabase avec le courriel normalisé');
ok(wp.$('ob-email-sent').classList.contains('on'),'confirmation de courriel requise après inscription par mot de passe');
const passwordPending=JSON.parse(wp.localStorage.getItem('maynd.auth.pending.v1'));
ok(passwordPending.passwordSignup===true&&!JSON.stringify(passwordPending).includes('motdepasse-test-8'),'le mot de passe n’est jamais enregistré localement');
wp.$('ob-login-email').value='testeur@exemple.fr';
wp.$('ob-login-password').value='motdepasse-test-8';
ok(await wp.obLoginWithPassword(),'connexion par mot de passe réussie');
ok(passwordCalls.login.email==='testeur@exemple.fr'&&passwordCalls.login.password==='motdepasse-test-8','connexion transmise à Supabase');
wp.$('ob-login-email').focus();
wp.$('ob-login-email').dispatchEvent(new wp.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
ok(wp.document.activeElement===wp.$('ob-login-password'),'Entrée depuis le courriel place le curseur dans le mot de passe');
wp.$('ob-login-password').dispatchEvent(new wp.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
await new Promise(resolve=>setTimeout(resolve,20));
ok(passwordLoginCount===2,'Entrée depuis le mot de passe lance la connexion');
wp.MAYND_SUPABASE_CLIENT.auth.signInWithPassword=async()=>({data:{user:null,session:null},error:new Error('Invalid login credentials')});
wp.$('ob-login-password').value='bad';
ok(!(await wp.obLoginWithPassword())&&/incorrect/.test(wp.$('ob-login-status').textContent),'identifiants incorrects affichés sans divulguer le compte');
wp.$('ob-login-email').value='testeur@exemple.fr';
ok(await wp.obForgotPassword(),'demande de réinitialisation envoyée');
ok(passwordCalls.reset.email==='testeur@exemple.fr'&&passwordCalls.reset.options.redirectTo==='http://localhost:5173/','lien de réinitialisation renvoie vers l’aperçu');
passwordSession={access_token:'recovery-token',user:{id:'password-user',email:'testeur@exemple.fr',is_anonymous:false}};
wp.history.replaceState(null,'','#access_token=recovery-token&type=recovery');
await wp.reprendreConnexionMaynd();
ok(wp.$('ob-reset-password').classList.contains('on'),'le retour de réinitialisation ouvre l’écran de nouveau mot de passe');
wp.eval("state.name='Noam'; state.birthYear=1989; state.onboarded=false; persist()");
wp.$('ob-reset-password-input').value='nouveau-mot-de-passe';
ok(await wp.obSetNewPassword()&&passwordCalls.update.password==='nouveau-mot-de-passe','nouveau mot de passe enregistré auprès de Supabase');
ok(wp.$('onboarding').classList.contains('done')&&wp.eval('state.onboarded'),'la réinitialisation retourne directement dans MAYND sans relancer l’inscription');
ok(wp.eval("state.name==='Noam'&&state.birthYear===1989"),'les informations locales de prénom et d’année de naissance sont conservées');
passwordSession={access_token:'guest-token',user:{id:'guest-password-user',is_anonymous:true}};
wp.$('ob-email').value='invité@exemple.fr';
wp.$('ob-signup-password').value='motdepasse-invite';
ok(await wp.obSignupWithPassword(),'conversion de la session de découverte par mot de passe acceptée');
const passwordGuestPending=JSON.parse(wp.localStorage.getItem('maynd.auth.pending.v1'));
ok(passwordCalls.update.email==='invité@exemple.fr'&&passwordCalls.update.password==='motdepasse-invite','la conversion rattache courriel et mot de passe au compte invité');
ok(passwordGuestPending.guestUpgrade&&passwordGuestPending.userId==='guest-password-user','la conversion garde le même identifiant invité');
ok(!JSON.stringify(passwordGuestPending).includes('motdepasse-invite'),'aucun mot de passe invité dans les données locales');
wp.eval("state.account={id:'logout-user',email:'sortie@exemple.fr',anonymous:false}; state.name='Noam'; state.birthYear=1989; state.onboarded=true; persist()");
wp.openProfile();
ok(wp.$('profile-sheet').querySelector('h2').textContent==='Mon compte'&&wp.$('profile-sheet').getAttribute('aria-label')==='Mon compte','l’espace du compte est nommé « Mon compte »');
ok(wp.$('profile-body').textContent.includes('sortie@exemple.fr')&&wp.$('profile-body').textContent.includes('effacer les données locales'),'le profil affiche le compte et l’action de déconnexion');
wp.confirm=()=>false;
ok(!(await wp.obLogoutMaynd())&&wp.eval("state.account.id==='logout-user'"),'annuler la déconnexion conserve session et données');
wp.confirm=()=>true;
ok(await wp.obLogoutMaynd(),'déconnexion Supabase réussie après confirmation');
ok(passwordCalls.signOut===1&&passwordSession===null,'la session Supabase est fermée');
ok(!wp.eval('state.account')&&!wp.eval('state.onboarded')&&!wp.eval("state.name==='Noam'"),'les données locales de MAYND sont réinitialisées');
ok(wp.$('ob-welcome').classList.contains('on'),'l’application revient à l’accueil de connexion');
wp.MAYND_SUPABASE_CLIENT.auth.signInWithPassword=async args=>({
  data:{user:{
    id:'logout-user',
    email:args.email,
    is_anonymous:false,
    user_metadata:{maynd_name:'Noam',maynd_birth_year:1989}
  },session:{access_token:'relogin-token'}},
  error:null
});
wp.$('ob-login-email').value='sortie@exemple.fr';
wp.$('ob-login-password').value='motdepasse-test-8';
ok(await wp.obLoginWithPassword(),'reconnexion au compte réussie après déconnexion');
ok(wp.$('onboarding').classList.contains('done')&&wp.eval('state.onboarded'),'un compte existant ouvre directement MAYND sans reprendre l’inscription');
ok(wp.eval("state.name==='Noam'&&state.birthYear===1989"),'le prénom et l’année de naissance sont restaurés depuis le compte');
wp.obShow('ob-firstname');
wp.$('ob-firstname-input').value='Noam';
wp.eval('state.birthYear=1989');
await wp.obSaveFirstname();
ok(passwordCalls.update.data.maynd_name==='Noam'&&passwordCalls.update.data.maynd_birth_year===1989,'le prénom et l’année sont enregistrés dans les métadonnées du compte');

console.log('  AUTH : '+pass+' réussis, '+fail+' échoués');
process.exit(fail?1:0);

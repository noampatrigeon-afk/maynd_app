import { JSDOM } from 'jsdom'; import fs from 'fs';
const html=fs.readFileSync(new URL('../dist/index.html', import.meta.url),'utf8');
let pass=0, fail=0; const fails=[];
const ok=(c,n)=>{ if(c) pass++; else { fail++; fails.push(n); console.log('  ✗ '+n); } };
function boot(){
  const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'https://maynd.fr/'});
  const w=dom.window; const errs=[];
  w.fetch=()=>Promise.resolve({ok:true,json:()=>Promise.resolve({text:'ok'})});
  w.MAYND_SUPABASE_CLIENT={auth:{signInWithOtp:async()=>({error:null}),updateUser:async args=>({data:{user:{id:'guest-user',email:args.email,is_anonymous:false}},error:null}),getSession:async()=>({data:{session:{access_token:'test-token',user:{id:'guest-user',is_anonymous:true}}},error:null}),signInAnonymously:async()=>({data:{session:{access_token:'test-token',user:{id:'guest-user',is_anonymous:true}},user:{id:'guest-user',is_anonymous:true}},error:null})}};
  w.scrollTo=()=>{}; w.HTMLElement.prototype.scrollIntoView=()=>{}; w.confirm=()=>true; w.alert=()=>{};
  w.addEventListener('error',e=>errs.push((e.message||String(e.error))+' @'+(e.lineno||'')));
  w.addEventListener('unhandledrejection',e=>errs.push('p:'+e.reason));
  w.__errs=errs; return w;
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
let w=boot(); await wait(90); const S=()=>w.eval('state');
w.enterApp(false); await wait(40); w.eval("state.tier='plus'");

console.log('\n=== 1. PRÉSENTATION DES ACCOMPAGNANTS ===');
ok(w.eval("JCARDS[3].go")==="openAgentDeck()",'la carte "Avec qui" ouvre la présentation');
w.showTab('accueil'); await wait(30);
ok(!!w.$('jrow') && w.$('jrow').querySelectorAll('.jcard').length===5,'rangée « Aller vers » rendue sur l’accueil');
ok(w.$('jrow').textContent.includes('Où tu vas') && w.$('jrow').textContent.includes('Comment tu vas') && w.$('jrow').textContent.includes('Qui tu es'),'cartes cap, humeur et profil affichées');
w.openAgentDeck(); await wait(60);
ok(w.$('deck').classList.contains('show'),'écran plein ouvert');
const pages=[...w.document.querySelectorAll('#deck-track .deck-page')];
ok(pages.length===17,'17 fiches, une par accompagnant');
// Depuis le 29/09 : un compteur « 1 / 17 » remplace les dix-sept points (22-retours-du-29-09.js).
ok(w.document.querySelectorAll('#deck-dots .deck-dot').length===0,'plus de rangée de dix-sept points');
ok(w.$('deck-count').textContent==='1 / 17','compteur de navigation sur la première fiche');
ok(!w.document.querySelector('#deck-track .deck-star'),'plus d\'étoile collée à la croix de fermeture');
ok(w.document.querySelectorAll('#deck-track .deck-fav[data-fav]').length===16,'un bouton favori sous chaque fiche, sauf MIA');
ok(/^Jouer$/.test((w.document.querySelector('.deck-page[data-id="miro"] .deck-replay')?.textContent||'').trim()) && !w.document.querySelector('.deck-page[data-id="mia"] .deck-replay'),'bouton de jeu sur les fiches des accompagnants, pas sur celle de MIA (son point de mesure est dans Parcours)');
const p0=pages[0].innerHTML;
ok(p0.includes('MIA') && p0.includes('Ce qu'),'fiche MIA détaillée');
const atlas=pages.find(p=>p.getAttribute('data-id')==='atlas').innerHTML;
ok(atlas.includes('Identité'),'domaine affiché');
ok(atlas.includes('qui tu es, et vers quoi tu vas'),'présentation développée, plus deux mots');
ok((atlas.match(/<li>/g)||[]).length===7,'4 actions + 3 situations détaillées');
ok(atlas.includes('Inclus dans MAYND'),'niveau d\'accès indiqué');
const eden=pages.find(p=>p.getAttribute('data-id')==='eden').innerHTML;
ok(eden.includes('Inclus dans MAYND') && !eden.includes('Exclusif'),'plus d\'accompagnant exclusif, abonnement unique (chantier 12)');
ok(eden.includes('consentement n')&&eden.includes('gociable'),'calibrage Eden respecté');
const neo=pages.find(p=>p.getAttribute('data-id')==='neo').innerHTML;
ok(neo.includes('Aucune étiquette'),'calibrage Neo respecté');
const soren=pages.find(p=>p.getAttribute('data-id')==='soren').innerHTML;
ok(soren.includes("l'autre parent") && !/pére|père|mère/i.test(soren),'Soren : parentalité non genrée');
const kael=pages.find(p=>p.getAttribute('data-id')==='kael').innerHTML;
ok(kael.includes('Jamais de dépassement'),'calibrage Kael respecté');
const ava=pages.find(p=>p.getAttribute('data-id')==='ava').innerHTML;
ok(!/étape/i.test(ava)||ava.includes('sans étape'),'Ava : aucune étape imposée');
ok(!/psycholog|thérapeut|clinique|patient/i.test(pages.map(p=>p.innerHTML).join('')),'aucun terme clinique');

console.log('\n=== 2. NAVIGATION DE LA PRÉSENTATION ===');
w.deckGo(3, true); await wait(40);
ok(w.eval('DECK_IDS')[3]==='atlas','navigation directe');
w.deckSync(3);
ok(w.$('deck-count').textContent==='4 / 17','repère suivi');
ok(/rgb|#/.test(w.$('deck').style.background),'le fond prend la couleur de l\'accompagnant');
w.eval("state.favorites=[]");
w.deckFav('atlas'); await wait(60);
ok(S().favorites.includes('atlas'),'favori depuis la présentation');
ok(/Retirer des favoris/.test(w.document.querySelector('#deck-track .deck-fav[data-fav="atlas"]').textContent),'le bouton reflète le nouvel état');
w.deckStart('atlas'); await wait(50);
ok(!w.$('deck').classList.contains('show'),'fermeture au démarrage');
ok(w.eval("threadParts()").includes('atlas'),'conversation lancée avec le bon accompagnant');
w.eval("state.tier='free'"); w.openAgentDeck(); await wait(50);
w.deckStart('eden'); await wait(40);
ok(!w.$('deck').classList.contains('show'),'agent verrouillé : la présentation se ferme');
w.eval("state.tier='plus'");

console.log('\n=== 3. COULEURS REPRISES DES QUESTIONNAIRES ===');
const qcols=w.eval("QTHEME.map(function(t){return t.bg})");
ok(qcols.length===7,'7 couleurs de questionnaire');
ok(qcols.includes('#E8467F'),'le rose entre dans la palette des questionnaires');
const acols=w.eval("ALL.map(function(a){return a.color})");
const allowed=['#974AF0','#6F2FC0','#FFC400','#8B5CF6','#16389E','#E5484D','#00A862','#FE6601','#3B2FA8','#0C96C7','#224CF2','#E07C00','#E8467F','#00875A','#BF5B2E'];
ok(acols.every(c=>allowed.includes(c)),'les accompagnants n\'utilisent que la palette');
// ordre réellement affiché : agents de base puis anciens exclusifs (regroupement interne par a.plus,
// même si l'abonnement unique du chantier 12 ne montre plus cette distinction à l'écran)
const shown=[].concat(w.eval("ALL.filter(function(a){return a.id!=='mia' && !a.plus}).map(function(a){return a.color})"),
                      w.eval("ALL.filter(function(a){return !!a.plus}).map(function(a){return a.color})"));
ok(!shown.some((c,i)=>i>0 && c===shown[i-1]),'jamais deux couleurs identiques côte à côte dans la liste affichée');
ok(w.eval("byId('mia').color")==='#974AF0','MIA garde le violet MAYND');
ok(new Set(acols).size>=8,'palette variée : '+new Set(acols).size+' couleurs');

console.log('\n=== 4. LE ROSE DANS L\'INSCRIPTION ===');
ok(w.eval("OB_SAT['ob-firstname']")==='#FFFFFF','écran prénom en blanc');
w.obShow('ob-firstname'); await wait(30);
ok(/rgb\(255, 255, 255\)|#FFFFFF/i.test(w.$('onboarding').style.background),'blanc appliqué');
w.startObjQuiz(); await wait(30);
w.objqPick(0); await wait(280); w.objqPick(0); await wait(280);
ok(/232, 70, 127/.test(w.$('orient').style.background),'rose dans le questionnaire');
w.objqClose();

console.log('\n=== 5. PLUS AUCUN ÉCRAN BLANC ===');
const obIds=[...w.document.querySelectorAll('#onboarding .ob-screen')].map(s=>s.id);
let blancs=[];
for(const id of obIds){
  w.obShow(id); await wait(18);
  const bg=w.$('onboarding').style.background;
  if((/255, 255, 255/.test(bg) || bg==='#FFFFFF' || !bg) && id!=='ob-firstname') blancs.push(id); // écran du prénom blanc exprès depuis le 23/07 (OB_SAT, 15-presentation-accompagnants.js)
}
ok(blancs.length===0,'aucun écran blanc sur '+obIds.length+' écrans'+(blancs.length?' ('+blancs.join(', ')+')':''));
ok(w.eval("Object.keys(OB_SOFT).length")>=11,'chaque écran de saisie a sa teinte');

console.log('\n=== 6. OBJECTIFS SUR L\'ACCUEIL ===');
w=boot(); await wait(90); w.enterApp(false); await wait(40); w.eval("state.tier='plus'");
w.showTab('accueil'); await wait(40);
ok(!!w.$('home-goals'),'bloc présent');
ok(w.$('home-goals').innerHTML.includes('Pas encore défini'),'cap vide signalé');
ok(w.$('home-goals').innerHTML.includes('Trouver mon objectif'),'invitation quand rien n\'est posé');
w.eval("state.cap='Être plus serein au travail'");
w.addObjective('Bloquer 20 min par jour', 5, 'mateo'); await wait(30);
w.showTab('accueil'); await wait(30);
const hg=w.$('home-goals').innerHTML;
ok(hg.includes('Être plus serein au travail'),'le cap est visible sur l\'accueil');
ok(hg.includes('Bloquer 20 min par jour'),'l\'objectif est visible sur l\'accueil');
ok(hg.includes('hg-bar'),'avancement affiché');
ok(hg.includes('+ 1 pas'),'action possible depuis l\'accueil');
const before=S().objectives[0].progress;
w.document.querySelector('#home-goals .hg-step').click(); await wait(40);
ok(S().objectives[0].progress===before+1,'un pas se coche depuis l\'accueil');
ok(w.$('home-goals').innerHTML.includes((before+1)+' / 5'),'l\'accueil se met à jour tout seul');

console.log('\n=== 7. HUMEUR ET BOUSSOLE : « TON SUIVI » VISIBLE EN BAS DU PARCOURS (décision du 29/09) ===');
ok(!w.$('tab-accueil').innerHTML.includes('id="suivi"'),'pas de suivi sur l\'accueil');
w.showTab('objectifs'); await wait(40);
ok(!!w.$('suivi') && w.$('obj-pad').innerHTML.includes('Ton suivi'),'« Ton suivi » affiché dans le parcours');
ok(!w.$('obj-pad').innerHTML.includes('suivi-curve'),'plus de courbe : les émojis de la semaine la remplacent');
ok(w.$('obj-pad').innerHTML.indexOf('Ton suivi') > w.$('obj-pad').innerHTML.indexOf('Ta supervision'),'le suivi reste en bas de l\'onglet');
w.showTab('accueil'); await wait(30); w.showTab('objectifs'); await wait(40);
ok(w.document.querySelectorAll('#suivi').length===1,'une seule section après plusieurs passages (pas de doublon)');
w.eval("state.moods=[]");
w.logMood('bien');
ok(w.eval('todayMood()')==='bien','l\'humeur du jour est bien enregistrée');
const sysMood=w.composeSystem();
ok(/humeur du jour/.test(sysMood),'l\'humeur alimente aussi MIA en arrière-plan (contexte système)');

console.log('\n=== 7bis. PERSONNALISATION : cap, profil psychologique et boussole alimentent aussi MIA ===');
w.eval("state.profile={key:'M',name:'Le Moteur'}; state.cap='Retrouver du calme'; state.capMeta=false; state.wheel={energie:3,serenite:8,confiance:5,lien:5,sens:5}");
const sysCtx=w.composeSystem();
ok(sysCtx.includes('Le Moteur'),'le profil psychologique alimente le contexte système');
ok(sysCtx.includes('Retrouver du calme'),'le cap alimente le contexte système');
ok(/nergie.*3\/10/.test(sysCtx),'la dimension la plus basse de la boussole alimente le contexte système');
ok(!sysCtx.includes('Sérénité'),'seules les dimensions basses de la boussole remontent, pas les bonnes');
w.eval("state.cap=''; state.capMeta=true");
ok(!w.composeSystem().includes('cap qu’elle s’est fixé'),'pas de cap encore choisi (capMeta) : rien d\'ajouté au contexte');

console.log('\n=== 8. PARCOURS DE A À Z ===');
const w2=boot(); await wait(90);
const c2=()=>{const s=w2.document.querySelector('#onboarding .ob-screen.on'); return s?s.id:'(aucun)';};
async function step(){
  const s=w2.document.querySelector('#onboarding .ob-screen.on');
  const btns=[...s.querySelectorAll('button[onclick]')].filter(b=>!b.className.includes('ob-back'));
  const main=btns.find(b=>b.className.includes('btn') && !b.className.includes('ghost')) || btns[0];
  main.click(); await wait(70);
  if(c2()==='ob-email-sent'){
    const pending=JSON.parse(w2.localStorage.getItem('maynd.auth.pending.v1'));
    w2.finaliserConnexionMaynd({id:pending.guestUpgrade?pending.userId:'test-user',email:pending.email,is_anonymous:false},pending);
  }
  return c2();
}
/* 21/10/2026 : le choix d'essayer ouvre une session temporaire avant le premier échange. */
let nRep=0;
w2.fetch=()=>{ nRep++; const txt= nRep===2 ? 'Je t’entends.\n[[CAP:Retrouver du calme au travail]]' : 'Je t’entends.';
  return Promise.resolve({ok:true,status:200,json:()=>Promise.resolve({text:txt})}); };
const welcomeMain=w2.$('ob-welcome').querySelector('.btn:not(.ghost)');
ok(/Essayer d’abord/.test(welcomeMain.textContent),'a. l\'accueil propose d\'essayer sans compte');
await w2.obCommencer(); await wait(90);
ok(c2()==='ob-firstname' && !w2.$('onboarding').classList.contains('done'),'a2. l’essai commence par l’écran de présentation');
ok(w2.eval('state.account.anonymous') && w2.eval('state.account.id')==='guest-user','a2 bis. session de découverte créée avant la conversation');
ok(/Présente-toi/.test(w2.$('ob-firstname').textContent),'a3. la première étape invite à se présenter');
ok(c2()==='ob-firstname' && nRep===0,'a4. aucune réponse de MIA avant la fin du tunnel');
w2.$('ob-firstname-input').value='Noam'; w2.obValidateName(); w2.obSaveFirstname(); await wait(20);
ok(w2.$('orient').classList.contains('show') && /Quel sera ton 1er objectif/.test(w2.$('or-inner').textContent),'a5. après le prénom, le tunnel présente le premier objectif');
ok(!w2.$('onboarding').classList.contains('done'),'a6. le questionnaire précède toujours l’entrée dans MAYND');
const objStart=w2.$('or-inner').querySelector('.qz2-foot button');
objStart.click(); await wait(20);
let objSteps=0;
while(w2.$('orient').classList.contains('show') && w2.document.querySelector('#or-inner .qz2-opt') && objSteps<12){
  w2.objqPick(0); objSteps++; await wait(190);
}
await wait(20);
ok(objSteps>0 && w2.eval('state.objectives.length')>0,'a7. le tunnel crée le premier objectif avant la conversation');
ok(w2.$('onboarding').classList.contains('done') && w2.eval('activeScreen()')==='tab-chat','a8. MIA s’ouvre après la création de l’objectif');
ok(!w2.$('mood-screen').classList.contains('show'),'a9. pas d’écran d’humeur avant la conversation');
const portes=[...w2.document.querySelectorAll('#messages .choix-row .choix-b')];
ok(/Qu’est-ce qui t’amène/.test(w2.$('messages').textContent) && portes.length===4,'a10. MIA accueille la personne après le tunnel');
portes[1].click(); await wait(150);
ok(w2.eval("activeThread().msgs.filter(function(m){return m.role==='user'}).length")===1 && nRep===1 && !w2.document.querySelector('#messages > .choix-row'),'a11. une porte d’entrée envoie le premier message, MIA répond');
for(const t of ['Je dors mal depuis que j’ai changé d’équipe','Je voudrais retrouver du calme au travail']){ w2.$('chat-input').value=t; await w2.send(); await wait(150); }
ok(!!w2.eval('state.cap') && !w2.eval('state.capMeta'),'a6. le premier objectif est défini avant l’entrée dans la conversation');
ok(!w2.document.querySelector('#messages .chat-carte.cap'),'a7. MIA ne redemande pas un cap déjà défini');
const garde=w2.document.querySelector('#messages .chat-carte.garde');
ok(!!garde,'a8. au troisième échange, MAYND propose de garder le fil');
[...garde.querySelectorAll('button')].find(b=>/Créer mon compte/.test(b.textContent)).click(); await wait(70);
ok(!w2.$('onboarding').classList.contains('done') && c2()==='ob-signup','a9. création de compte, au moment où elle a du sens');
w2.$('ob-email').value='a@b.fr'; w2.obToggleCgu();
ok(await step()==='ob-firstname','a10. version courte : du courriel directement au prénom');
w2.$('ob-firstname-input').value='Noam'; w2.obValidateName();
await step();
ok(w2.$('onboarding').classList.contains('done') && w2.eval('state.name')==='Noam' && w2.eval('state.account.email')==='a@b.fr','a11. compte créé, retour dans la discussion');
w2.MAYND_SUPABASE_CLIENT.auth.getSession=async()=>({data:{session:{access_token:'test-token',user:{id:'guest-user',email:'a@b.fr',is_anonymous:false}}},error:null});
/* L'inscription complète reste disponible (bouton « Inscription » de l'accueil). */
w2.openInscription(); await wait(30); w2.obShow('ob-signup'); await wait(70);
w2.$('ob-email').value='a@b.fr'; w2.obToggleCgu();
ok(await step()==='ob-firstname','b. prénom après validation du lien');
w2.$('ob-firstname-input').value='Noam'; w2.obValidateName();
ok(await step()==='ob-account-success','c. compte créé');
w2.enterApp(false); await wait(50); w2.eval("state.tier='plus'");
w2.startQuiz(); await wait(40);
for(let i=0;i<9;i++){ const b=w2.document.querySelectorAll('#quiz-inner .qz2-opt'); if(b.length) b[1].click(); else if(typeof w2.qzSkipText==='function') w2.qzSkipText(); await wait(250); }
try{ w2.qzClose(); }catch(e){}
w2.startObjQuiz(); await wait(40);
for(let i=0;i<9;i++){ w2.objqPick(0); await wait(270); }
ok(w2.eval('state').objAnswers!==null,'i. questionnaire cap terminé');
w2.showTab('accueil'); await wait(40);
ok(w2.$('home-goals').innerHTML.includes('hg-obj'),'j. l\'objectif créé apparaît sur l\'accueil');
w2.openAgentDeck(); await wait(60); w2.closeDeck();
for(const tab of ['accueil','chat','objectifs']){ w2.showTab(tab); await wait(40); }
for(const fn of ['openDrawer','openProfile','openParts','openPro','openObjSheet','openWheelSheet','openFocusSheet','openFormules']){
  if(typeof w2[fn]==='function'){ try{ w2[fn](); }catch(e){ w2.__errs.push(fn+':'+e.message); } await wait(25); }
}
let clicked=0;
for(const tab of ['accueil','objectifs']){
  w2.showTab(tab); await wait(35);
  for(const b of [...w2.document.querySelectorAll('#tab-'+tab+' [onclick]')]){ try{ b.click(); clicked++; }catch(e){ w2.__errs.push('clic:'+e.message); } await wait(4); }
}
ok(clicked>20,clicked+' éléments cliqués');
ok(w2.__errs.length===0,'k. aucune erreur sur tout le parcours'+(w2.__errs.length?' : '+w2.__errs.slice(0,4).join(' | '):''));

console.log('\n=== 9. INTÉGRITÉ ===');
const skip=new Set(['this','event','window','document','return','void','true','false','if','let','const','var']);
const names=new Set();
for(const h of [...html.matchAll(/\son(?:click|input|change|scroll)="([^"]+)"/g)].map(m=>m[1])){
  const mm=h.trim().match(/^([a-zA-Z_$][\w$]*)\s*\(/); if(mm && !skip.has(mm[1])) names.add(mm[1]);
}
const undef=[...names].filter(n=>typeof w[n]!=='function');
ok(undef.length===0,'toutes les fonctions de boutons définies'+(undef.length?' ('+undef.join(', ')+')':''));
ok((html.match(/(linear|radial)-gradient/g)||[]).length===4 /* 2 masques de fondu + 2 dégradés du jeu, exception CLAUDE.md du 28/09 */,'zéro dégradé visuel');
ok(w.__errs.length===0,'aucune erreur runtime'+(w.__errs.length?' : '+w.__errs.slice(0,3).join(' | '):''));

console.log('\n  RÉSULTAT : '+pass+' réussis, '+fail+' échoués');
if(fail) console.log('  Échecs : '+fails.join(' | '));
process.exit(fail?1:0);

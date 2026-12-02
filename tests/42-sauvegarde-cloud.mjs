import { JSDOM } from 'jsdom';
import fs from 'fs';

const html=fs.readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../supabase/migrations/20261028160000_maynd_user_state.sql',import.meta.url),'utf8');
const dom=new JSDOM(html,{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost:5173/'});
const w=dom.window;
w.fetch=()=>Promise.resolve({ok:true,json:()=>Promise.resolve({content:[]})});
w.scrollTo=()=>{};
await new Promise(resolve=>setTimeout(resolve,60));

let pass=0,fail=0;
const ok=(condition,name)=>{ condition?pass++:(fail++,console.log('  ✗ '+name)); };
let remoteState={
  version:1,
  name:'Compte distant',
  cap:'Prendre confiance',
  profile:{key:'M',name:'Profil distant'},
  moods:[{day:'2026-10-28',k:'bien',note:'Note privée'}],
  favorites:['otis'],
  dossier:{situation:'Résumé du parcours'},
  alertes:[{at:123,niveau:2,citation:'Signal de suivi',threadId:'thread-cloud'}],
  roadmapSigned:{at:456,by:'Ton professionnel référent'},
  bilanHistory:[{text:'Bilan conservé',date:789}]
};
let savedRow=null;
let remoteExists=true;
const calls=[];
w.MAYND_SUPABASE_CLIENT={
  auth:{getSession:async()=>({data:{session:{user:{id:'compte-test'}}},error:null})},
  from(table){
    calls.push({table});
    return {
      select(){ return this; },
      eq(column,value){ calls.push({column,value}); return this; },
      maybeSingle:async()=>({data:remoteExists?{state:remoteState}:null,error:null}),
      upsert:async(row,options)=>{ savedRow=row; calls.push({upsert:row,options}); return {error:null}; }
    };
  }
};

w.eval("state.account={id:'compte-test',email:'test@maynd.fr'}; state.name='Valeur locale'; persist();");
w.init();
await new Promise(resolve=>setTimeout(resolve,80));
ok(w.eval("state.name==='Compte distant' && state.cap==='Prendre confiance'"),'la sauvegarde du compte est rechargée au démarrage');

w.eval("state.account={id:'compte-test',email:'test@maynd.fr'}; state.name='Valeur locale'; state.threads=[{id:'local-thread',msgs:[{content:'conversation locale'}]}]; state.apiKeys={secret:'ne-pas-synchroniser'}; state.favorites=['mia'];");
const restored=await w.restoreMayndCloudState('compte-test','compte-test');
ok(restored,'la sauvegarde distante est chargée');
ok(w.eval("state.name==='Compte distant' && state.cap==='Prendre confiance'"),'cap et prénom restaurés depuis le compte');
ok(w.eval("state.profile.name==='Profil distant' && state.moods[0].note==='Note privée'"),'profil et notes d’humeur restaurés');
ok(w.eval("state.favorites[0]==='otis' && state.dossier.situation==='Résumé du parcours'"),'accompagnants et dossier de supervision restaurés');
ok(w.eval("state.alertes.length===1 && state.roadmapSigned.at===456 && state.bilanHistory[0].text==='Bilan conservé'"),'alertes, signature et bilans restaurés');
ok(w.eval("state.threads[0].id==='local-thread' && state.apiKeys.secret==='ne-pas-synchroniser'"),'conversations et clés restent locales');

w.eval("state.name='Modification de test'; state.favorites=['leo']; persist();");
await new Promise(resolve=>setTimeout(resolve,380));
ok(savedRow && savedRow.user_id==='compte-test','les changements sont envoyés sous le bon identifiant');
ok(savedRow.state.name==='Modification de test' && savedRow.state.favorites[0]==='leo','les champs modifiés sont enregistrés');
ok(!Object.prototype.hasOwnProperty.call(savedRow.state,'threads') && !Object.prototype.hasOwnProperty.call(savedRow.state,'apiKeys'),'la sauvegarde distante exclut conversations et clés');

savedRow=null;
remoteExists=false;
remoteState=null;
w.eval("state.account={id:'ancien-compte'}; state.name='Ancien compte'; state.cap='Ancien cap'; state.moods=[{k:'dur'}];");
await w.restoreMayndCloudState('nouveau-compte','ancien-compte');
ok(w.eval("state.name==='' && state.cap==='' && state.moods.length===0"),'un nouveau compte ne reçoit pas les données locales de l’ancien');

ok(/enable row level security/i.test(migration),'la table active la sécurité au niveau des lignes');
ok((migration.match(/auth\.uid\(\).*user_id|user_id.*auth\.uid\(\)/gi)||[]).length>=3,'chaque règle limite l’accès au compte courant');
ok(/to authenticated/i.test(migration) && /revoke all .* from public, anon, authenticated/i.test(migration),'seuls les comptes authentifiés disposent des droits nécessaires');

console.log('  CLOUD : '+pass+' réussis, '+fail+' échoués');
process.exit(fail?1:0);

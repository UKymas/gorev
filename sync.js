/* Kayıtlar GitHub'daki GİZLİ "gorev-veri" deposunda data.json dosyasında durur.
   Değişiklik önce cihaza yazılır, sonra GitHub'a gönderilir; internet yoksa bekler. */
const GH_REPO='gorev-veri';
const ghCall=(cfg,path,opt={})=>fetch('https://api.github.com/repos/'+encodeURIComponent(cfg.user)+'/'+GH_REPO+path,
  Object.assign({cache:'no-store'},opt,{headers:Object.assign({Authorization:'Bearer '+cfg.key,Accept:'application/vnd.github+json'},opt.headers)}));
const b64=s=>{const a=new TextEncoder().encode(s);let o='';for(let i=0;i<a.length;i+=8192)o+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(o)};
const unb64=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)));

async function githubCheck(cfg){
  try{
    const r=await ghCall(cfg,'');
    if(r.status===401)return 'Anahtar yanlış ya da süresi dolmuş.';
    if(!r.ok)return 'Depo bulunamadı. Kullanıcı adını ve anahtarın depo iznini kontrol et.';
    const repo=await r.json();
    if(!repo.private)return 'Veri deposu herkese açık. Önce GitHub ayarlarından Private yap.';
    return '';
  }catch(e){return 'İnternete ulaşılamadı.'}
}

/* gizli depodaki resim.jpg ve kisisel.json; cihazda saklanır ki internetsiz de görünsün */
async function githubPersonal(cfg,show){
  const k='gorev-kisisel-'+cfg.user;
  let p={};try{p=JSON.parse(localStorage.getItem(k))||{}}catch(e){}
  show(p);
  const raw=path=>ghCall(cfg,'/contents/'+path,{headers:{Authorization:'Bearer '+cfg.key,Accept:'application/vnd.github.raw+json'}});
  try{
    const i=await raw('kisisel.json');
    if(i.ok)p.name=(await i.json()).isim;
    const r=await raw('resim.jpg');
    if(r.ok){const blob=new Blob([await r.arrayBuffer()],{type:'image/jpeg'});
      p.photo=await new Promise(done=>{const f=new FileReader();f.onload=()=>done(f.result);f.readAsDataURL(blob)})}
    show(p);
    localStorage.setItem(k,JSON.stringify(p));
  }catch(e){}
}

function githubStore(cfg,status){
  const read=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))||d}catch(e){return d}};
  const key='gorev-veri-'+cfg.user, listeners={};
  let cache=read(key,{data:{},wait:{}}), fresh=false, busy=false, again=false;
  const keep=()=>{try{localStorage.setItem(key,JSON.stringify(cache))}catch(e){status('Cihazda yer kalmadı.')}};
  const apply=(data,wait)=>{for(const [path,v] of Object.entries(wait)){const [c,id]=path.split('/');data[c]=data[c]||{};if(v===null)delete data[c][id];else data[c][id]=v}return data};
  const emit=()=>Object.entries(listeners).forEach(([c,f])=>f({
    docs:Object.entries(cache.data[c]||{}).map(([id,v])=>({id,data:()=>v})),metadata:{fromCache:!fresh}}));

  async function pull(){
    const r=await ghCall(cfg,'/contents/data.json');
    if(r.status===404)return {data:{},sha:undefined};
    if(!r.ok)throw r.status;
    const f=await r.json();
    let content=f.content;
    if(!content){const g=await ghCall(cfg,'/git/blobs/'+f.sha);if(!g.ok)throw g.status;content=(await g.json()).content}
    return {data:JSON.parse(unb64(content)),sha:f.sha};
  }
  async function sync(){
    if(busy){again=true;return}
    busy=true;
    try{
      for(let attempt=0;attempt<4;attempt++){
        const remote=await pull(), sending=Object.assign({},cache.wait);
        const data=apply(remote.data,sending);
        if(Object.keys(sending).length){
          const r=await ghCall(cfg,'/contents/data.json',{method:'PUT',body:JSON.stringify({message:'kayit',content:b64(JSON.stringify(data)),sha:remote.sha})});
          if(r.status===409||r.status===422)continue; /* başka cihaz araya girdi: yeniden oku */
          if(!r.ok)throw r.status;
          for(const p in sending)if(cache.wait[p]===sending[p])delete cache.wait[p];
        }
        cache.data=apply(data,cache.wait); fresh=true; keep(); status(''); emit();
        break;
      }
    }catch(e){
      status(e===401?'GitHub anahtarının süresi dolmuş. Yeniden bağlan.':e===403?'GitHub izin vermedi. Anahtarın "Contents: Read and write" iznini kontrol et.':'Eşitlenemedi. Yazdıkların cihazda duruyor, internet gelince gönderilecek.');
      if(e===401){localStorage.removeItem('gorev-baglanti');document.getElementById('login').hidden=false}
    }
    busy=false;
    if(again){again=false;sync()}
  }
  function change(path,value){
    cache.wait[path]=value; apply(cache.data,{[path]:value}); keep(); emit(); sync();
    return Promise.resolve();
  }
  setInterval(()=>{if(!document.hidden)sync()},30000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
  window.addEventListener('online',sync);
  return{collection:c=>({
    doc:id=>{id=id||Date.now().toString(36)+Math.random().toString(36).slice(2,8);
      return{id,set:v=>change(c+'/'+id,v),delete:()=>change(c+'/'+id,null)}},
    onSnapshot:f=>{listeners[c]=f;setTimeout(()=>{emit();sync()})}
  })};
}

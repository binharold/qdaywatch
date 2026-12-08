"use strict";
const SEL={get_owner_type:"0xae4c53adcf230c976273bd2a636233f06e97b1d4a68208d3d10a80d2f8a0a4",get_guardian:"0x24fd89f2d8a7798e705aa5361f39154ca43e03721c05188285138f16018955d",get_signers:"0x2b8faca80de28f81027b46c4f3cb534c44616e721ae9f1e96539c6b54a1d932",get_public_key:"0x1a35984e05126dbecb7c3bb9929e7dd9106d460c59b1633739a5c733a5fb13b",get_implementation:"0x21691762da057c1b71f851f9b709e0c143628acf6e0cbc9735411a65663d747",get_owner:"0x3ee0bfaf5b124501fef19bbd1312e71f6966d186c42eeb91d1bff729b91d1d4",getSigner:"0x239e10ae97b247b05959d468aa46c8d2a3ecdc7802dcf7ba10b891b9c08a372",get_signer:"0xf61a8b8e15155ea3d0e1ca54ed317967796991fb1679df36ab9f60c5713e43",balanceOf:"0x2e4263afad30923c891518314c3c95dbe830a16874e8abc5777a9a20b54c76e"};
const TOKENS=[["STRK","0x4718f5a0fc34cc1af16a1cdee98ffb20c31f5cd61d6ab07201858f4287c938d"],["ETH","0x49d36570d4e46f48e99674bd3fcc84644ddd6b96f7c741b1562b82f9e004dc7"]];
const ARGENT_TYPES=["Stark curve (ECDSA)","secp256k1 (ECDSA)","secp256r1 / P-256 (ECDSA)","Ethereum signature (secp256k1)","Passkey / WebAuthn (P-256)"];
const STARK="Stark curve (ECDSA)";
function fmtUnits(lowHex,highHex){
  const v=(BigInt(highHex||"0x0")<<128n)+BigInt(lowHex||"0x0"),u=10n**18n;
  if(v===0n)return "0";
  const whole=v/u,frac=v%u;
  if(whole>=1000n)return whole.toLocaleString("en-US");
  const f=frac.toString().padStart(18,"0").slice(0,whole>=1n?2:4).replace(/0+$/,"");
  const s=whole.toString()+(f?"."+f:"");
  return s==="0"?"<0.0001":s;
}
async function scanAccount(address,rpc){
  const out={address,deployed:true,isAccount:true,family:"Unknown account",scheme:"Could not determine",pq:false,upgradeable:false,legacy:false,keyOnChain:true,nonce:0,classHash:null,balances:[]};
  const call=async(to,fn,calldata)=>{try{return await rpc("starknet_call",[{contract_address:to,entry_point_selector:SEL[fn],calldata:calldata||[]},"latest"]);}catch(e){return null;}};
  const bal=Promise.all(TOKENS.map(async([sym,t])=>{const r=await call(t,"balanceOf",[address]);return r&&r.length?{sym,amount:fmtUnits(r[0],r[1]),zero:/^0x0*$/.test(r[0])&&/^0x0*$/.test(r[1]||"0x0")}:null;}));
  try{out.classHash=await rpc("starknet_getClassHashAt",["latest",address]);}
  catch(e){if(/not found/i.test(e.message)){out.deployed=false;out.isAccount=false;out.keyOnChain=false;out.family="Undeployed address";out.scheme="None";out.balances=(await bal).filter(Boolean);return out;}throw e;}
  const [cls,nonce,balances]=await Promise.all([rpc("starknet_getClass",["latest",out.classHash]),rpc("starknet_getNonce",["latest",address]),bal]);
  out.nonce=parseInt(nonce,16)||0;out.balances=balances.filter(Boolean);
  let abi=(typeof cls.abi==="string"?cls.abi:JSON.stringify(cls.abi||[])).toLowerCase();
  if(!abi.includes("__validate__")&&abi.includes("get_implementation")){
    /* legacy Cairo 0 proxy: the account logic lives in the implementation class */
    const impl=await call(address,"get_implementation");
    if(impl&&impl[0]&&!/^0x0*$/.test(impl[0])){try{const c2=await rpc("starknet_getClass",["latest",impl[0]]);abi=(typeof c2.abi==="string"?c2.abi:JSON.stringify(c2.abi||[])).toLowerCase();out.legacy=true;out.implHash=impl[0];}catch(e){}}
  }
  const has=k=>abi.includes(k);
  out.upgradeable=has('"upgrade"')||has("upgradeable")||has("upgradable");
  if(!has("__validate__")&&!(out.legacy&&(has("__execute__")||has("is_valid_signature")||has("isvalidsignature")))){out.isAccount=false;out.keyOnChain=false;out.family="Contract, not an account";out.scheme="No signing key";return out;}
  if(has("falcon")){out.family="Falcon account";out.scheme="Falcon-512 (lattice-based)";out.pq=true;return out;}
  if(out.legacy){
    if(has('"getsigner"')){out.family="Argent, legacy Cairo 0";if(await call(address,"getSigner"))out.scheme=STARK;}
    else if(has('"get_signer"')||has('"get_signers"')){out.family="Braavos, legacy Cairo 0";if(await call(address,"get_signer")||await call(address,"get_signers"))out.scheme=STARK;}
    else{out.family="Legacy Cairo 0 account";if(await call(address,"get_public_key"))out.scheme=STARK;}
    return out;
  }
  if(has("controller::")){out.family="Cartridge Controller";out.scheme="Passkey / WebAuthn (P-256) plus session keys";return out;}
  if(has("braavos")){
    out.family="Braavos";
    const s=await call(address,"get_signers");
    if(s){const n=x=>parseInt(x,16);const nStark=n(s[0]);const nSecp=n(s[1+nStark]);const nWeb=n(s[2+nStark+nSecp]);
      const parts=[];if(nStark)parts.push(STARK);if(nSecp)parts.push("hardware key, secp256r1");if(nWeb)parts.push("Passkey / WebAuthn (P-256)");
      out.scheme=parts.join(" + ")||out.scheme;}
    return out;
  }
  if(has("argent")){
    out.family="Argent (Ready)";
    const t=await call(address,"get_owner_type");
    if(t)out.scheme=ARGENT_TYPES[parseInt(t[0],16)]||out.scheme;
    else if(await call(address,"get_owner"))out.scheme=STARK;
    return out;
  }
  if(has("openzeppelin")){out.family="OpenZeppelin account";if(await call(address,"get_public_key"))out.scheme=STARK;return out;}
  if(await call(address,"get_public_key"))out.scheme=STARK;
  return out;
}

const SNAP={"block":17901461,"items":[{"address":"0xd8219cfb9927c3baba540ab6684e94a58844eae0c170f568ba4620bc10050f","deployed":true,"isAccount":true,"family":"Argent (Ready)","scheme":"Stark curve (ECDSA)","pq":false,"upgradeable":true,"legacy":false,"keyOnChain":true,"nonce":82991,"classHash":"0x36078334509b514626504edc9fb252328d1a240e4e948bef8d0c08dff45927f","balances":[{"sym":"STRK","amount":"4,061","zero":false},{"sym":"ETH","amount":"0.9214","zero":false}],"label":"Argent"},{"address":"0x3d79b3657d4e513414d99a2594a302c8b17d6e110f9a534e635fb250b0ee8ce","deployed":true,"isAccount":true,"family":"Braavos","scheme":"Stark curve (ECDSA)","pq":false,"upgradeable":true,"legacy":false,"keyOnChain":true,"nonce":222045,"classHash":"0x816dd0297efc55dc1e7559020a3a825e81ef734b558f03c83325d4da7e6253","balances":[{"sym":"STRK","amount":"163,432","zero":false},{"sym":"ETH","amount":"<0.0001","zero":false}],"label":"Braavos"},{"address":"0x1a4edc870eb8da3b73ab70d5dffc5c0a14a6ab1ad612845add04200582bffa4","deployed":true,"isAccount":true,"family":"OpenZeppelin account","scheme":"Stark curve (ECDSA)","pq":false,"upgradeable":false,"legacy":false,"keyOnChain":true,"nonce":240081,"classHash":"0x5431265f9d2416426da800a23ddd3fe33db8e2b9fe96dbc48588ac3ac70c091","balances":[{"sym":"STRK","amount":"1,793","zero":false},{"sym":"ETH","amount":"0","zero":true}],"label":"OpenZeppelin"},{"address":"0x11a38b6ac19b58545cfc10d72cde8c7dbfd9346670cbbd410026ff1ef3f1e76","deployed":true,"isAccount":true,"family":"Cartridge Controller","scheme":"Passkey / WebAuthn (P-256) plus session keys","pq":false,"upgradeable":true,"legacy":false,"keyOnChain":true,"nonce":3118,"classHash":"0x743c83c41ce99ad470aa308823f417b2141e02e04571f5c0004e743556e7faf","balances":[{"sym":"STRK","amount":"66.2","zero":false},{"sym":"ETH","amount":"0","zero":true}],"label":"Controller"},{"address":"0x5b06de92c71d4545e09768c16f50e0cbd1a703f358c146da0854f812b0f9b45","deployed":true,"isAccount":true,"family":"Argent, legacy Cairo 0","scheme":"Stark curve (ECDSA)","pq":false,"upgradeable":true,"legacy":true,"keyOnChain":true,"nonce":21,"classHash":"0x25ec026985a3bf9d0cc1fe17326b245dfdc3ff89b8fde106542a3ea56c5a918","balances":[{"sym":"STRK","amount":"0","zero":true},{"sym":"ETH","amount":"<0.0001","zero":false}],"implHash":"0x33434ad846cdd5f23eb73ff09fe6fddd568284a0fb7d1be20ee482f044dabe2","label":"Legacy 2022"}]};
const RPCS=(location.hostname.endsWith(".github.io")?[]:["/api/rpc"]).concat(["https://starknet-rpc.publicnode.com","https://api.zan.top/public/starknet-mainnet","https://starknet.api.onfinality.io/public"]);
let rid=0,rpcAt=0;
async function rpc(method,params){
  let last;
  for(let i=0;i<RPCS.length;i++){
    const u=RPCS[(rpcAt+i)%RPCS.length];
    let j;
    try{
      const r=await fetch(u,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:++rid,method,params}),signal:typeof AbortSignal!=="undefined"&&AbortSignal.timeout?AbortSignal.timeout(6000):undefined});
      if(!r.ok)throw new Error("http "+r.status);
      j=await r.json();
    }catch(e){last=e;continue;}           /* network or node failure: try the next node */
    if(j.error&&/too many|rate.?limit|api key|quota|upgrade/i.test(j.error.message||"")){last=new Error(j.error.message);continue;} /* node refusing, not the chain */
    rpcAt=(rpcAt+i)%RPCS.length;
    if(j.error)throw new Error(j.error.message); /* a real answer from the chain */
    return j.result;
  }
  throw last||new Error("no node reachable");
}
const norm=a=>"0x"+a.trim().toLowerCase().replace(/^0x0*/,"");
const $=id=>document.getElementById(id);
const el=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e;};
const SNAP_SRC="Stored read from Starknet mainnet, block "+SNAP.block.toLocaleString("en-US")+", Nov 13, 2026.";
const still=matchMedia("(prefers-reduced-motion: reduce)").matches;
const tok=(n,e)=>getComputedStyle(e||document.documentElement).getPropertyValue(n).trim();
const T={};["ground","panel","ink","ink-2","rule","curve","coral","amber","mint"].forEach(n=>T[n]=tok("--"+n));
function fit(c){const w=c.clientWidth,h=c.clientHeight,d=Math.min(devicePixelRatio||1,2);if(c.width!==Math.round(w*d)||c.height!==Math.round(h*d)){c.width=Math.round(w*d);c.height=Math.round(h*d);}const g=c.getContext("2d");g.setTransform(d,0,0,d,0,0);g.clearRect(0,0,w,h);return [g,w,h];}

function verdict(r){
  if(!r.deployed) return {level:"neutral",ket:"|no key⟩",title:"No account is deployed here",text:"No public key has been written to the chain, so there is nothing to break yet. It becomes visible the moment the account is deployed."};
  if(!r.isAccount) return {level:"neutral",ket:"|no key⟩",title:"A contract with no signing key",text:"This address does not validate transactions like a wallet. Its risk depends on the accounts that control it."};
  if(r.pq) return {level:"good",ket:"|quantum-safe⟩",title:"Uses a quantum-resistant signature",text:"The account validates with lattice-based Falcon signatures, which Shor's algorithm does not break."};
  if(r.upgradeable) return {level:"warn",ket:"|exposed, upgradable⟩",title:"Breakable today, but it can upgrade",text:"The signature rests on an elliptic curve and the public key is on-chain. The contract supports upgrades, so it can move to a quantum-resistant signature without moving assets."};
  return {level:"bad",ket:"|exposed, locked⟩",title:"Breakable, and it cannot upgrade",text:"The signature rests on an elliptic curve, the public key is on-chain, and the contract has no upgrade function. Staying safe means moving assets to a new account."};
}

/* ---- the Stark curve, y² = x³ + x + b over the reals (b = 3 for the drawing) ---- */
const B=3,GX=-1.1,G0=[GX,Math.sqrt(GX**3+GX+B)];
function ecAdd(P,Q){const l=Math.abs(P[0]-Q[0])<1e-9?(3*P[0]*P[0]+1)/(2*P[1]):(Q[1]-P[1])/(Q[0]-P[0]);const x=l*l-P[0]-Q[0];return [x,l*(P[0]-x)-P[1]];}
const MULT=[G0];for(let k=2;k<=8;k++)MULT.push(ecAdd(MULT[k-2],G0));
const VIEW={x0:-2.1,x1:3.5,y0:-6.6,y1:6.6};
const inView=P=>P[0]<VIEW.x1&&Math.abs(P[1])<VIEW.y1;
function drawCurve(c,t,opts){
  const [g,w,h]=fit(c),pad=14;
  const X=x=>pad+(x-VIEW.x0)/(VIEW.x1-VIEW.x0)*(w-2*pad),Y=y=>h-pad-(y-VIEW.y0)/(VIEW.y1-VIEW.y0)*(h-2*pad);
  g.strokeStyle=T.rule;g.lineWidth=1;g.beginPath();g.moveTo(X(VIEW.x0),Y(0));g.lineTo(X(VIEW.x1),Y(0));g.moveTo(X(0),Y(VIEW.y0));g.lineTo(X(0),Y(VIEW.y1));g.stroke();
  const root=-1.2134;g.strokeStyle=T.curve;g.lineWidth=1.6;g.beginPath();
  for(let s=-1;s<=1;s+=2){let first=true;for(let i=0;i<=220;i++){const u=i/220,x=root+(VIEW.x1-root)*u*u,y=s*Math.sqrt(Math.max(0,x**3+x+B));if(Math.abs(y)>VIEW.y1+1)break;first?g.moveTo(X(x),Y(y)):g.lineTo(X(x),Y(y));first=false;}}
  g.stroke();
  const K=MULT.length,step=1100,cycle=(K+3)*step,tt=opts.frozen?K*step:(still?cycle-1:(t%cycle)),shown=Math.min(K,1+Math.floor(tt/step)),found=tt>(K+1)*step;
  g.font='500 12px "IBM Plex Mono",monospace';
  if(!opts.quiet&&shown>1&&shown<=K&&!found){ /* construction for the newest hop */
    const A=MULT[shown-2],R=MULT[shown-1],m=Math.abs(A[0]-G0[0])<1e-9?(3*A[0]*A[0]+1)/(2*A[1]):(G0[1]-A[1])/(G0[0]-A[0]);
    const xa=Math.min(A[0],G0[0],R[0],VIEW.x1)-.3,xb=Math.min(Math.max(A[0],G0[0],R[0])+.3,VIEW.x1);
    g.strokeStyle=T["ink-2"];g.globalAlpha=.7;g.setLineDash([3,4]);g.beginPath();g.moveTo(X(xa),Y(A[1]+m*(xa-A[0])));g.lineTo(X(xb),Y(A[1]+m*(xb-A[0])));
    if(inView(R)){g.moveTo(X(R[0]),Y(-R[1]));g.lineTo(X(R[0]),Y(R[1]));}g.stroke();g.setLineDash([]);g.globalAlpha=1;
  }
  for(let k=1;k<=shown;k++){const P=MULT[k-1];if(!inView(P))continue;const last=k===K,px=X(P[0]),py=Y(P[1]);
    g.fillStyle=last?T.coral:(k===1?T.ink:T.curve);g.beginPath();g.arc(px,py,last||k===1?4.5:3.2,0,7);g.fill();
    g.fillStyle=last?T.coral:T.ink;g.textAlign=P[0]>2.2?"right":"left";
    const lab=k===1?"G":(last?(found?"Q = "+K+"·G":"Q = k·G"):k+"G");
    if(!opts.quiet||k===1||last)g.fillText(lab,px+(P[0]>2.2?-9:9),py+(P[1]>0?-8:16));}
  if(!opts.quiet){g.textAlign="left";g.fillStyle=found?T.coral:T["ink-2"];g.fillText(found?"Shor: k = "+K:(shown>=K?"classical: k = ?":"hop "+shown+" of k"),pad,h-pad+2);}
}

/* ---- lattice cartoon ---- */
function drawLattice(c){
  const [g,w,h]=fit(c),cx=w/2,cy=h/2,u=Math.min(w,h)/7.5,a=[1,.18],b=[.32,1];
  g.fillStyle=T["ink-2"];
  for(let i=-8;i<=8;i++)for(let j=-8;j<=8;j++){const x=cx+(i*a[0]+j*b[0])*u,y=cy-(i*a[1]+j*b[1])*u;if(x<4||y<4||x>w-4||y>h-4)continue;g.globalAlpha=.75;g.beginPath();g.arc(x,y,1.8,0,7);g.fill();}
  g.globalAlpha=1;
  const arrow=(v,col,dash)=>{const x=cx+v[0]*u,y=cy-v[1]*u,an=Math.atan2(y-cy,x-cx);g.strokeStyle=col;g.fillStyle=col;g.lineWidth=1.8;g.setLineDash(dash||[]);g.beginPath();g.moveTo(cx,cy);g.lineTo(x,y);g.stroke();g.setLineDash([]);g.beginPath();g.moveTo(x,y);g.lineTo(x-8*Math.cos(an-.4),y-8*Math.sin(an-.4));g.lineTo(x-8*Math.cos(an+.4),y-8*Math.sin(an+.4));g.closePath();g.fill();};
  const lin=(i,j)=>[i*a[0]+j*b[0],i*a[1]+j*b[1]];
  arrow(lin(3,-2),T["ink-2"],[4,4]);arrow(lin(2,-1),T["ink-2"],[4,4]);
  arrow(a,T.mint);arrow(b,T.mint);
  g.fillStyle=T.ink;g.beginPath();g.arc(cx,cy,3,0,7);g.fill();
  g.font='500 12px "IBM Plex Mono",monospace';g.textAlign="left";g.fillStyle=T.mint;g.fillText("short basis (secret)",10,18);g.fillStyle=T["ink-2"];g.fillText("long basis (public)",10,h-10);
}

/* ---- Bloch sphere ---- */
const THETA={good:0,warn:2.05,bad:Math.PI};
let blochLevel=null,blochCv=null,theta=Math.PI/2;
function drawBloch(t){
  if(!blochCv||!blochCv.isConnected)return;
  const [g,S]=fit(blochCv),cx=S/2,cy=S/2,R=S*.36,k=.3;
  g.lineWidth=1;g.strokeStyle=T["ink-2"];g.globalAlpha=.3;
  for(const lat of [-60,-30,30,60]){const a=lat*Math.PI/180,y0=cy-R*Math.sin(a),r=R*Math.cos(a);g.beginPath();g.ellipse(cx,y0,r,r*k,0,0,Math.PI);g.stroke();g.setLineDash([1.5,3]);g.beginPath();g.ellipse(cx,y0,r,r*k,0,Math.PI,2*Math.PI);g.stroke();g.setLineDash([]);}
  for(const lon of [30,60]){g.beginPath();g.ellipse(cx,cy,R*Math.sin(lon*Math.PI/180),R,0,0,7);g.stroke();}
  g.globalAlpha=.7;g.beginPath();g.ellipse(cx,cy,R,R*k,0,0,Math.PI);g.stroke();
  g.setLineDash([2,4]);g.beginPath();g.ellipse(cx,cy,R,R*k,0,Math.PI,2*Math.PI);g.stroke();g.beginPath();g.moveTo(cx,cy-R-6);g.lineTo(cx,cy+R+6);g.stroke();g.setLineDash([]);
  g.globalAlpha=1;g.strokeStyle=T.ink;g.lineWidth=1.25;g.beginPath();g.arc(cx,cy,R,0,7);g.stroke();
  g.font='500 11px "IBM Plex Mono",monospace';g.textAlign="center";g.fillStyle=T.mint;g.fillText("|safe⟩",cx,cy-R-14);g.fillStyle=T.coral;g.fillText("|exposed⟩",cx,cy+R+23);
  g.fillStyle=T.ink;g.beginPath();g.arc(cx,cy-R,2.5,0,7);g.fill();g.beginPath();g.arc(cx,cy+R,2.5,0,7);g.fill();
  const target=THETA[blochLevel];
  if(target==null){g.fillStyle=T["ink-2"];g.beginPath();g.arc(cx,cy,3.5,0,7);g.fill();return;}
  theta+=(target-theta)*(still?1:.06);
  const phi=still?.8:t/1700,s=Math.sin(theta),x=s*Math.cos(phi),y=s*Math.sin(phi),z=Math.cos(theta),px=cx+R*x,py=cy-R*z+R*k*y;
  const col=tok("--lv",blochCv.closest(".verdict"))||T.ink;
  if(s>.05){g.strokeStyle=col;g.globalAlpha=.55;g.setLineDash([2,3]);g.beginPath();g.ellipse(cx,cy-R*z,R*s,R*k*s,0,0,7);g.stroke();g.setLineDash([]);g.globalAlpha=1;}
  g.strokeStyle=col;g.lineWidth=2;g.beginPath();g.moveTo(cx,cy);g.lineTo(px,py);g.stroke();
  const an=Math.atan2(py-cy,px-cx),hh=9;g.fillStyle=col;g.beginPath();g.moveTo(px,py);g.lineTo(px-hh*Math.cos(an-.38),py-hh*Math.sin(an-.38));g.lineTo(px-hh*Math.cos(an+.38),py-hh*Math.sin(an+.38));g.closePath();g.fill();
  g.fillStyle=T.ink;g.beginPath();g.arc(cx,cy,2.5,0,7);g.fill();
}

function jumpToUpgrade(){
  closeOffer();
  const s=$("upgrade");
  if(!s)return;
  s.scrollIntoView({behavior:still?"auto":"smooth",block:"start"});
  s.classList.remove("flash");void s.offsetWidth;s.classList.add("flash");
  setTimeout(()=>s.classList.remove("flash"),1900);
  const h=$("upgrade-h");if(h){h.tabIndex=-1;h.focus({preventScroll:true});}
}
function reading(wrap,k,v,mark){const d=el("div"),dd=el("dd");if(mark)dd.appendChild(el("span","mark "+mark));dd.appendChild(document.createTextNode(v));d.append(el("dt",null,k),dd);wrap.appendChild(d);}
function render(r,source){
  const v=verdict(r),out=$("out");out.textContent="";
  const vd=el("div","verdict");vd.dataset.level=v.level;
  blochCv=el("canvas");blochCv.id="bloch";blochCv.setAttribute("role","img");blochCv.setAttribute("aria-label","Bloch sphere showing state "+v.ket);
  const vt=el("div","vtext");vt.append(el("div","state",v.ket),el("h2",null,v.title),el("p",null,v.text));
  const vacts=el("div","vacts");
  if(v.level==="warn"&&$("upgrade")){
    const up=el("a","go sm","Rehearse upgrade on Sepolia →");up.href="#upgrade";
    up.addEventListener("click",e=>{e.preventDefault();jumpToUpgrade();});
    vacts.appendChild(up);
  }
  const share=el("button","ghost sm","Copy result link");share.type="button";
  share.addEventListener("click",()=>{const u=location.origin+location.pathname+"?a="+r.address;const done=m=>{share.textContent=m;setTimeout(()=>{share.textContent="Copy result link";},2200);};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(u).then(()=>done("Link copied"),()=>done("Copy failed"));else done("Copy failed");});
  const voy=el("a","ghost sm","Voyager ↗");voy.href="https://voyager.online/contract/"+r.address;voy.target="_blank";voy.rel="noopener";
  vacts.append(share,voy);
  vt.appendChild(vacts);
  vd.append(blochCv,vt);out.appendChild(vd);
  blochLevel=v.level;
  const rd=el("dl","readings");
  reading(rd,"Account",r.family);
  if(r.isAccount){
    reading(rd,"Signature",r.scheme,r.pq?"good":"bad");
    reading(rd,"Key on-chain",r.keyOnChain?"Yes":"No",r.keyOnChain?"bad":"good");
    reading(rd,"Upgradable",r.upgradeable?"Yes":"No",r.upgradeable?"good":"bad");
    const held=(r.balances||[]).filter(b=>!b.zero).map(b=>b.amount+" "+b.sym).join(" · ");
    reading(rd,"Behind this key",held||"No STRK or ETH");
  }
  out.appendChild(rd);
  const det=el("details");det.appendChild(el("summary",null,"Raw readings"));
  const d2=el("dl"),add=(k,val,m)=>{d2.append(el("dt",null,k),el("dd",m?"mono":null,val));};
  add("Address",r.address,true);
  if(r.classHash)add("Class hash",r.classHash,true);
  if(r.implHash)add("Implementation",r.implHash,true);
  if(r.isAccount)add("Transactions sent",r.nonce.toLocaleString("en-US"));
  det.appendChild(d2);
  const foot=el("div","platefoot");foot.appendChild(det);
  out.appendChild(foot);
  $("srcline").textContent=source;
  if(still)drawBloch(0);
}
function message(t){hideOffer();const out=$("out");out.textContent="";blochCv=null;out.appendChild(el("p","msg",t));$("srcline").textContent="No reading.";}
function mark(a){document.querySelectorAll(".chip").forEach(c=>c.setAttribute("aria-pressed",String(c.dataset.a===a)));}

/* After a scan the visitor asked for, a small card offers the Sepolia rehearsal when the account can upgrade. */
let offerOff=false,offerT=0;
function hideOffer(){clearTimeout(offerT);const o=$("offer");if(o){o.hidden=true;$("offer-t").textContent="";}}
function closeOffer(){offerOff=true;hideOffer();}
function offer(r){
  hideOffer();const s=$("upgrade");
  if(!s||!$("offer")||offerOff||verdict(r).level!=="warn")return;
  const me=scanNo;
  offerT=setTimeout(()=>{const b=s.getBoundingClientRect();if(me!==scanNo||offerOff||(b.top<innerHeight&&b.bottom>0))return;
    $("offer").hidden=false;$("offer-t").append("Make this account ",el("span","nw","quantum-safe?"));},700);
}
if($("offer")&&$("upgrade")){
  $("offer-go").addEventListener("click",jumpToUpgrade);
  $("offer-no").addEventListener("click",closeOffer);$("offer-x").addEventListener("click",closeOffer);
  addEventListener("keydown",e=>{if(e.key==="Escape"&&!$("offer").hidden)closeOffer();});
  if("IntersectionObserver" in window)new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)&&!$("offer").hidden)closeOffer();},{threshold:.15}).observe($("upgrade"));
}

const syncClear=()=>{if($("clear"))$("clear").hidden=!$("addr").value.trim();};
let scanNo=0;
async function scan(raw){
  hideOffer();
  const a=norm(raw);
  if(!/^0x[0-9a-f]{1,64}$/.test(a)){message("That doesn't look like a Starknet address. Enter a hex address that starts with 0x and has at most 64 digits.");return;}
  mark(a);
  const me=++scanNo,snap=SNAP.items.find(i=>i.address===a);
  $("go").disabled=true;$("go").textContent="Scanning…";$("out").classList.add("scanning");
  try{
    const r=await Promise.race([scanAccount(a,rpc),new Promise((_,rej)=>setTimeout(()=>rej(new Error("timeout")),15000))]);
    if(me===scanNo){render(r,"Live read from Starknet mainnet, just now.");offer(r);try{history.replaceState(null,"","?a="+a);}catch(e){}}
  }catch(e){
    if(me!==scanNo)return;
    if(snap){render(snap,"No Starknet node answered just now. Showing a stored read from block "+SNAP.block.toLocaleString("en-US")+", Nov 13, 2026.");offer(snap);}
    else message("No Starknet node answered just now, so this address could not be scanned. Public nodes get busy; try again in a minute.");
  }finally{if(me===scanNo){$("go").disabled=false;$("go").textContent="Scan wallet";$("out").classList.remove("scanning");}}
}
SNAP.items.forEach(i=>{
  const b=el("button","chip");b.type="button";b.dataset.a=i.address;b.setAttribute("aria-pressed","false");
  const lv=verdict(i).level;
  b.append(el("span","dot "+(lv==="good"?"good":lv==="warn"?"warn":lv==="bad"?"bad":"")),document.createTextNode(i.label));
  b.addEventListener("click",()=>{$("addr").value=i.address;syncClear();scan(i.address);});
  $("samples").appendChild(b);
});
$("f").addEventListener("submit",e=>{e.preventDefault();scan($("addr").value);});
$("addr").addEventListener("input",syncClear);
$("addr").addEventListener("focus",()=>{const cur=norm($("addr").value);if(SNAP.items.some(i=>i.address===cur))$("addr").select();});
$("addr").addEventListener("paste",e=>{const t=e.clipboardData?.getData("text")?.trim();if(t&&/^0x[0-9a-fA-F]{1,64}$/.test(t))setTimeout(()=>{syncClear();scan($("addr").value);},0);});
if($("clear"))$("clear").addEventListener("click",()=>{$("addr").value="";syncClear();$("addr").focus();});
if($("paste"))$("paste").addEventListener("click",async()=>{
  const btn=$("paste");
  try{
    const txt=(await navigator.clipboard.readText()).trim();
    if(txt){$("addr").value=txt;syncClear();scan(txt);return;}
  }catch{}
  $("addr").focus();$("addr").select();
  btn.textContent="Press Ctrl+V";setTimeout(()=>{btn.textContent="Paste";},2000);
});

/* ---- 6,000-qubit field ---- */
const cv=$("field"),cx=cv.getContext("2d");
let cols=0,rows=0,sp=0,heat=null;
function layout(){
  const w=cv.clientWidth,h=cv.clientHeight;if(!w||!h)return;const d=Math.min(devicePixelRatio||1,2);
  cv.width=Math.round(w*d);cv.height=Math.round(h*d);cx.setTransform(d,0,0,d,0,0);
  sp=Math.sqrt(w*h/6000);cols=Math.max(1,Math.floor(w/sp));rows=Math.max(1,Math.floor(h/sp));
  heat=new Float32Array(cols*rows);
  if(still)for(let i=0;i<cols*rows;i+=37)heat[i]=.9;
}
function drawField(){
  if(!heat)return;const w=cv.clientWidth,h=cv.clientHeight,n=cols*rows,r=sp>8?1.2:.9;
  cx.clearRect(0,0,w,h);
  if(!still)for(let k=0;k<n/350;k++)heat[(Math.random()*n)|0]=1;
  const ox=(w-(cols-1)*sp)/2,oy=(h-(rows-1)*sp)/2;
  cx.fillStyle=T["ink-2"];cx.globalAlpha=.55;
  for(let i=0;i<n;i++){if(heat[i]>.1)continue;cx.fillRect(ox+(i%cols)*sp-r,oy+((i/cols)|0)*sp-r,2*r,2*r);}
  cx.fillStyle=T.coral;
  for(let i=0;i<n;i++){if(heat[i]<=.1)continue;cx.globalAlpha=heat[i];const q=r*1.6;cx.fillRect(ox+(i%cols)*sp-q,oy+((i/cols)|0)*sp-q,2*q,2*q);if(!still)heat[i]-=.02;}
  cx.globalAlpha=1;
}
function statics(){drawCurve($("figCurve"),0,{quiet:true,frozen:true});drawLattice($("figLattice"));}
function frame(t){drawCurve($("curve"),t,{});drawField();drawBloch(t);if(!still)requestAnimationFrame(frame);}
layout();statics();requestAnimationFrame(frame);
let rz;addEventListener("resize",()=>{clearTimeout(rz);rz=setTimeout(()=>{layout();statics();if(still)frame(0);},150);});
if(document.fonts&&document.fonts.ready)document.fonts.ready.then(()=>{statics();if(still)frame(0);});

/* Open on ?a=0x… when present; otherwise show the first sample at once and refresh it live. */
const asked=new URLSearchParams(location.search).get("a");
if(asked&&/^0x[0-9a-fA-F]{1,64}$/.test(asked.trim())){$("addr").value=norm(asked);syncClear();message("Reading the chain…");scan(asked);}
else{$("addr").value=SNAP.items[0].address;syncClear();mark(SNAP.items[0].address);render(SNAP.items[0],SNAP_SRC);
  scanAccount(SNAP.items[0].address,rpc).then(r=>{if(scanNo===0)render(r,"Live read from Starknet mainnet, just now.");}).catch(()=>{});}

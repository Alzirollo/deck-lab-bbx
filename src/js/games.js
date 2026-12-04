// ---------- Scontri: un solo calcolo per il Builder e per le statistiche ----------
// games() elenca ogni scontro con la combo mia che l'ha giocato e quanto pesa:
//  - torneo segnato scontro per scontro (anche quello in corso): peso 1
//  - allenamento: peso dell'arena (vedi trainWeight), la metà se mia contro mia, corretto per il lancio da solo
//  - torneo segnato solo con vittorie e sconfitte: ogni incontro vale per tutte e tre le combo della fase (agg:true).
//    Entra nell'indice del Builder; nei grafici no, perché non si sa quale trottola ha giocato.
// Ogni voce: {combo, blade, ratchet, bit (nomi), key (id della configurazione), won, draw, f, t, src, wt, ev|arena, agg, oppBlade (lama avversaria, se segnata), mode (modalità della lama, es. alta/bassa)}
function games(){
  const out=[];
  const push=(c,won,draw,f,t,src,extra)=>{ if(!c||!c.blade) return;
    out.push({combo:c, mode:c.mode||"", blade:nm("blade",c.blade), ratchet:c.ratchet?nm("ratchet",c.ratchet):"", bit:c.bit?nm("bit",c.bit):"", key:comboId(c), won, draw, f, t, src, wt:1, ...extra}) };
  const fromPhases=(phases,date,label)=>{ const t0=new Date((date||"2000-01-01")+"T12:00:00").getTime();
    (phases||[]).forEach((ph,pi)=>{
      const bt=(ph.matches||[]).flatMap(m=>m.battles||[]);
      if(bt.length){ (ph.matches||[]).forEach((m,mi)=>(m.battles||[]).forEach((b,bi)=>
        push((ph.combos||[])[b.bey], b.side==="me", b.side==="draw", b.f, t0+pi*1e5+mi*1e3+bi, "torneo", {ev:label, ...(b.ob?{oppBlade:b.ob}:{}), ...(b.mode?{mode:b.mode}:{})}))); return }
      const w=+ph.wins||0, l=+ph.losses||0;
      (ph.combos||[]).forEach(c=>{ if(w) push(c,true,false,"",t0+pi*1e5,"torneo",{ev:label, wt:w, agg:true}); if(l) push(c,false,false,"",t0+pi*1e5,"torneo",{ev:label, wt:l, agg:true}) });
    }) };
  S.results.forEach(r=>fromPhases(phasesOf(r), r.date, r.event));
  if(S.live) fromPhases(S.live.phases, S.live.date, S.live.event);
  (S.trainLog||[]).forEach(e=>{
    const mvm=!!(e.b && e.b.mine!==false);
    // lancio da solo: la trottola lanciata per prima perde rotazione prima che parta l'altra
    const f=(mvm && e.solo && (e.first==="a"||e.first==="b")) ? (e.side===e.first ? SOLO_FIRST_WIN : SOLO_SECOND_WIN) : 1;
    const wa=trainWeight(e.arena,e.a,mvm)*f, wb=mvm?trainWeight(e.arena,e.b,true)*f:0;
    // opp: la combo mia dall'altra parte (mia contro mia); pairWt: peso dello scontro per la classifica personale
    push(e.a, e.side==="a", e.side==="draw", e.f, e.t, "allenamento", {arena:e.arena, wt:wa, ...(mvm?{opp:e.b, lead:true, pairWt:Math.min(wa,wb)}:{})});
    if(mvm) push(e.b, e.side==="b", e.side==="draw", e.f, e.t, "allenamento", {arena:e.arena, wt:wb, opp:e.a, lead:false, pairWt:Math.min(wa,wb)});
  });
  return out.sort((a,b)=>a.t-b.t);
}
// Scontri singoli, per i grafici
const battleRecords = () => games().filter(r=>!r.agg);
// Classifica personale per pezzo ("blade:<id>") e per combo ("combo:<lama>|<ratchet>|<punta>"), per l'indice del Builder.
// w, l = vittorie e sconfitte pesate. pct = forza stimata contro una tua combo media (50 = nella media).
// La forza tiene conto di chi hai battuto: negli scontri mia contro mia battere Wand Wizard vale più che battere una combo debole.
// Gli avversari dei tornei e quelli segnati in allenamento contano come due "avversari medi" (torneo, altri).
let _pstats = {};   // si azzera a ogni disegno (render)
function personalStats(withTraining){
  const ck = withTraining ? "t" : "n"; if(_pstats[ck]) return _pstats[ck];
  const st=new Map(); const add=(k,w,l)=>{ const o=st.get(k)||{w:0,l:0}; o.w+=w; o.l+=l; st.set(k,o) };
  const G=games().filter(g=>!g.draw && (withTraining || g.src==="torneo"));
  for(const g of G){
    const w=g.won?g.wt:0, l=g.won?0:g.wt, c=g.combo;
    for(const t of ["blade","ratchet","bit"]) if(c[t]) add(t+":"+refId(t,c[t]), w, l);
    add("combo:"+g.key, w, l);
  }
  const levels = { combo: c=>comboId(c) };
  for(const t of ["blade","ratchet","bit"]) levels[t] = c=>c[t]?refId(t,c[t]):"";
  for(const [lv, keyOf] of Object.entries(levels)){
    const fit=btFit(G, keyOf);
    for(const [k,v] of fit){ const o=st.get(lv+":"+k); if(o){ o.pct=v.pct; o.g=v.g } }
  }
  return (_pstats[ck]=st);
}
// Bradley-Terry pesato (algoritmo MM). Ogni nodo parte con una vittoria e una sconfitta contro un riferimento,
// così con pochi scontri la forza resta vicina alla media.
function btFit(G, keyOf){
  const M=[]; // [vincitore, perdente, peso]
  for(const g of G){
    const i=keyOf(g.combo); if(!i) continue;
    let j;
    if(g.opp){ if(!g.lead) continue; j=keyOf(g.opp); if(!j || j===i) continue }
    else j = "F:"+(g.src==="torneo"?"torneo":"avv");
    const w=g.opp?g.pairWt:g.wt; if(!(w>0)) continue;
    M.push(g.won?[i,j,w]:[j,i,w]);
  }
  const nodes=[...new Set(M.flatMap(m=>[m[0],m[1]]))]; if(!nodes.length) return new Map();
  const p=new Map(nodes.map(n=>[n,1])), W=new Map(nodes.map(n=>[n,0])), N=new Map(nodes.map(n=>[n,0]));
  for(const [a,b,w] of M){ W.set(a,W.get(a)+w); N.set(a,N.get(a)+w); N.set(b,N.get(b)+w) }
  const PRIOR=1; // una vittoria e una sconfitta contro il riferimento (forza 1)
  for(let it=0; it<300; it++){
    const den=new Map(nodes.map(n=>[n, 2*PRIOR/(p.get(n)+1)]));
    for(const [a,b,w] of M){ const x=w/(p.get(a)+p.get(b)); den.set(a,den.get(a)+x); den.set(b,den.get(b)+x) }
    let ch=0; for(const n of nodes){ const v=(W.get(n)+PRIOR)/den.get(n); ch=Math.max(ch,Math.abs(Math.log(v/p.get(n)))); p.set(n,v) }
    if(ch<1e-6) break;
  }
  // 50% = la media geometrica delle tue combo (senza gli avversari "medi")
  const mine=nodes.filter(n=>!n.startsWith("F:")); const gm=Math.exp(mine.reduce((a,n)=>a+Math.log(p.get(n)),0)/(mine.length||1));
  return new Map(nodes.map(n=>{ const v=p.get(n)/gm; return [n, {pct:v/(v+1)*100, g:N.get(n)}] }));
}

import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CashClosure, CashClosuresReport, CashierRankingReport, RedistributionReport } from '../../integrations/src/gambarte-report.client';

const navy='#0a2c52', orange='#f58200', ink='#10213c';
const money=(n:number)=>new Intl.NumberFormat('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
const esc=(s:unknown)=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const t=(x:number,y:number,v:unknown,size=26,color=ink,bold=false,anchor='start')=>`<text x="${x}" y="${y}" font-family="DejaVu Sans" font-size="${size}" font-weight="${bold?700:400}" fill="${color}" text-anchor="${anchor}">${esc(v)}</text>`;
const box=(x:number,y:number,w:number,h:number,fill:string)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="${fill}"/>`;
const logo=readFileSync(resolve(process.cwd(),'assets/gambarte-logo.png')).toString('base64');
const frame=(title:string,sub:string,h:number,body:string)=>`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${h}"><rect width="1080" height="${h}" fill="#f1f4f8"/>${box(18,18,1044,h-36,'#fff')}<path d="M920 18h115q27 0 27 27v90z" fill="${orange}"/><image href="data:image/png;base64,${logo}" x="52" y="49" width="330" height="78"/><path d="M410 48v83" stroke="${navy}" stroke-width="3"/>${t(445,84,title,31,navy,true)}${t(445,120,sub,21)}<path d="M52 155h976" stroke="#d3dce8" stroke-width="2"/>${body}<path d="M65 ${h-70}h250 M765 ${h-70}h250" stroke="${orange}" stroke-width="3"/>${t(540,h-61,'GAMBARTE BOLIVIA',22,navy,true,'middle')}</svg>`;
const png=async(s:string)=>(await sharp(Buffer.from(s)).png().toBuffer()).toString('base64');
const person=(r:CashClosure)=>r.cajero?.trim()||r.login;

export async function renderClosureSummaryCard(r:CashClosuresReport):Promise<string>{
  const agencies=new Map<string,Map<string,CashClosure[]>>();
  for(const c of r.cierres){const a=agencies.get(c.agencia)??new Map<string,CashClosure[]>();const k=`${c.login}|${c.numCaja}`;a.set(k,[...(a.get(k)??[]),c]);agencies.set(c.agencia,a);}
  let y=245,ok=0,open=0,diff=0,body=t(70,215,`Fecha: ${r.fecha}`,29,navy,true);
  for(const [agency,people] of agencies){body+=box(55,y,970,112+people.size*68,'#f4f7fb')+box(55,y,970,69,navy)+t(82,y+46,agency,29,'#fff',true);y+=118;
    for(const rows of people.values()){const first=rows[0]!;const unclosed=rows.some(x=>x.sinCerrar),bad=rows.some(x=>!x.conciliado);const color=unclosed?'#b77900':bad?'#b42318':'#138a43';const state=unclosed?'SIN CERRAR':bad?'DETALLE ENVIADO':'OK';if(unclosed)open++;else if(bad)diff++;else ok++;body+=box(80,y-35,920,55,unclosed?'#fff5e4':bad?'#fdebe9':'#e8f7ed')+t(105,y+2,unclosed?'○':bad?'!':'✓',30,color,true)+t(155,y,person(first),25,ink,true)+t(965,y,state,20,color,true,'end');y+=68;}y+=28;}
  if(!agencies.size)body+=t(70,305,'Sin cajas con actividad en esta fecha.');
  body+=box(55,y+20,970,135,'#edf3f9')+t(220,y+83,ok,43,'#138a43',true,'middle')+t(540,y+83,open,43,'#b77900',true,'middle')+t(860,y+83,diff,43,'#b42318',true,'middle')+t(220,y+125,'Conciliada',20,ink,false,'middle')+t(540,y+125,'Sin cerrar',20,ink,false,'middle')+t(860,y+125,'Con diferencia',20,ink,false,'middle');
  return png(frame('Resumen de Cajas','Estado por Agencia',Math.max(680,y+260),body));
}
export async function renderClosureExceptionCard(date:string,rows:CashClosure[]):Promise<string>{
  const first=rows[0];if(!first)throw new Error('Empty cash exception');const h=Math.max(790,650+rows.length*70);let b=box(55,180,970,80,'#fde6e3')+t(540,232,'DIFERENCIA DE CIERRE DE CAJA',31,'#a51612',true,'middle');
  b+=t(75,315,`Fecha de cierre: ${date}`)+t(75,360,`Agencia: ${first.agencia}`)+t(75,405,`Caja: ${first.numCaja}`)+t(75,450,`Cajero: ${person(first)} (${first.login})`);
  b+=box(55,490,970,60,navy)+t(85,532,'Detalle por moneda',27,'#fff',true);let y=595;
  for(const c of rows){const bad=c.tipo==='faltante';b+=box(65,y-34,950,58,bad?'#fdebe9':'#e6f7eb')+t(90,y+3,c.moneda,27,navy,true)+t(980,y+3,`${bad?'Faltante':'Sobrante'} de ${money(Math.abs(c.diferencia))}`,26,bad?'#a51612':'#126c32',true,'end');y+=70;}
  b+=t(75,y+30,`Estado: ${first.estadoFalla??'Pendiente de revisión'}`,22,ink,true);if(first.glosa)b+=t(75,y+68,`Glosa: ${first.glosa.slice(0,65)}`,19);b+=box(55,h-155,970,65,'#edf3f9')+t(85,h-112,'Requiere revisión administrativa.',24,navy,true);
  return png(frame('Excepción de Caja','Cierre de Caja',h,b));
}
export async function renderRankingCard(r:CashierRankingReport):Promise<string>{
  let b=t(70,215,`Fecha: ${r.fecha}`,27,navy,true),y=250;
  r.ranking.slice(0,3).forEach((v,i)=>{b+=box(55,y,970,88,i===0?'#fff0d9':'#f3f6fb')+t(85,y+55,i+1,35,orange,true)+t(145,y+39,(v.nombre||v.cajero).slice(0,38),25,ink,true)+t(145,y+68,`${v.agencias||'Sin agencia'} · ${v.n_ops} operaciones`,18,'#52606d')+t(990,y+54,`Bs ${money(v.utilidad)}`,25,'#087539',true,'end');y+=102;});
  if(!r.ranking.length)b+=t(75,310,'Sin operaciones para esta fecha.');return png(frame('Top 3 - Utilidad Cambiaria','Ranking diario',Math.max(680,y+165),b));
}
export async function renderRedistributionCard(r:RedistributionReport):Promise<string>{
  let b=t(70,215,`Período: ${r.ini} - ${r.fin}`,23)+box(55,245,465,120,'#e8f7ed')+box(540,245,485,120,'#edf3fc')+t(80,287,'Ganancia potencial estimada',20,ink,true)+t(80,340,`Bs ${money(r.ganancia_total)}`,35,'#087539',true)+t(565,287,'Oportunidades identificadas',20,ink,true)+t(565,340,r.oportunidades.length,37,navy,true);let y=405;
  for(const v of r.oportunidades.slice(0,5)){b+=box(55,y,970,100,'#f3f6fb')+t(80,y+40,`${v.moneda}: ${v.agencia_origen} → ${v.agencia_destino}`.slice(0,58),23,navy,true)+t(80,y+76,`${money(v.saldo_me)} ${v.moneda} · Potencial Bs ${money(v.ganancia_potencial)}`,20);y+=115;}
  if(!r.oportunidades.length)b+=box(55,y,970,85,'#e8f7ed')+t(80,y+54,'No se identificaron oportunidades de redistribución.',24,'#126c32',true);
  const h=Math.max(700,y+220);b+=t(70,h-140,'Estimación sujeta a validación operativa antes de transferir.',18,'#52606d');return png(frame('Oportunidades de Redistribución','Inventario y demanda',h,b));
}

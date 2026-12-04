(()=>{'use strict';
const $=id=>document.getElementById(id);
let period='30d',request=0;
const buttons=$('tz-revenue-periods');
function setPeriod(next){period=next;buttons?.querySelectorAll('[data-period]').forEach(b=>{const on=b.dataset.period===period;b.classList.toggle('is-active',on);b.setAttribute('aria-pressed',on?'true':'false')});$('tz-revenue-updated').textContent='Période sélectionnée : '+({ '30d':'30 jours','90d':'90 jours','1y':'1 an','all':'historique complet'}[period])+' · source en cours de raccordement';}
buttons?.addEventListener('click',e=>{const b=e.target.closest('[data-period]');if(b)setPeriod(b.dataset.period)});
$('tz-revenue-refresh')?.addEventListener('click',()=>{request++;$('tz-revenue-updated').textContent='Actualisation demandée · aucune source connectée pour le moment';$('tz-revenue-status').textContent='La structure est prête. Le connecteur de données sera activé après validation des sources et de leurs formats.'});
$('tz-revenue-search')?.addEventListener('input',()=>{const q=$('tz-revenue-search').value.trim();$('tz-revenue-rows').innerHTML='<tr><td colspan="8">'+(q?'Aucun jeu de données chargé pour filtrer « '+q.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))+' ».':'Connexion à la source de revenus en préparation. Aucune valeur n’est inventée.')+'</td></tr>'});
$('tz-revenue-sort')?.addEventListener('change',()=>{$('tz-revenue-updated').textContent='Tri sélectionné : '+$('tz-revenue-sort').selectedOptions[0].textContent+' · en attente des données'});
window.tzLoadRevenue=()=>{if(!$('tz-revenue'))return;setPeriod(period)};
window.tzRevenueDiagnostics={phase:'ui-scaffold',connected:false,period:()=>period};
})();
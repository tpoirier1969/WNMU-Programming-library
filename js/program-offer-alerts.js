// Shared operational alerts, restricted to explicitly authorized staff.
(() => {
  let busy = false, alerts = [], history = [], lastSession = null, permitted = false, showingHistory = false, resolving = false;
  let nextPoll = 0;
  const interval = 60000;
  let button, dialog, list, heading, historyButton;
  const dateFmt = new Intl.DateTimeFormat('en-US',{timeZone:'America/Detroit',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
  const format = value => value ? dateFmt.format(new Date(value)) + ' ET' : 'Not confirmed';
  const labels = {late_revision:'Late package revision',rights_withdrawal:'Rights withdrawn',schedule_restriction:'Scheduling restriction',possible_conflict:'Possible schedule conflict'};
  function initUi() {
    if (button) return;
    const style = document.createElement('style');
    style.textContent = '#programOfferAlertsDialog{width:min(680px,calc(100vw - 28px));max-height:85vh;border:1px solid #d0d5dd;border-radius:12px;padding:20px;background:#fff;color:#172b3c;box-shadow:0 18px 70px #0004;z-index:10000}#programOfferAlertsDialog::backdrop{background:#0006}#programOfferAlertsDialog h2{margin:0;font-size:1.2rem}#programOfferAlertsDialog .offer-alert-item{border-top:1px solid #ddd;padding:12px 0}#programOfferAlertsDialog p{margin:5px 0;white-space:pre-wrap;overflow-wrap:anywhere}#programOfferAlertsDialog .offer-alert-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px}#programOfferAlertsButton{white-space:nowrap}';
    document.head.appendChild(style);
    button = document.createElement('button');
    button.type='button';button.id='programOfferAlertsButton';button.className='secondary';button.hidden=true;
    document.getElementById('adminBtn')?.before(button);
    dialog=document.createElement('dialog');dialog.id='programOfferAlertsDialog';dialog.setAttribute('aria-labelledby','programOfferAlertHeading');
    heading=document.createElement('h2');heading.id='programOfferAlertHeading';heading.textContent='Urgent programming alerts';
    list=document.createElement('div');
    const close=document.createElement('button');close.type='button';close.className='ghost';close.textContent='Dismiss (keep pending)';
    close.addEventListener('click',()=>dialog.close());
    historyButton=document.createElement('button');historyButton.type='button';historyButton.className='secondary';historyButton.textContent='Resolution history';historyButton.addEventListener('click',async()=>{showingHistory=!showingHistory;render();if(showingHistory)await poll(true);});dialog.append(heading,historyButton,list,close);document.body.appendChild(dialog);
    button.addEventListener('click',()=>{if(!permitted)return;showingHistory=false;render();if(!dialog.open)dialog.showModal();});
  }
  function render() {
    button.textContent='Urgent alerts ('+alerts.length+')';
    button.classList.toggle('primary',alerts.length>0);
    list.replaceChildren();
    historyButton.textContent=showingHistory?'Pending alerts':'Resolution history';
    const rows=showingHistory?history:alerts;
    if(!rows.length){const p=document.createElement('p');p.textContent=showingHistory?'No resolved alerts.':'No pending alerts.';list.append(p);return;}
    for(const alert of rows){
      const card=document.createElement('section');card.className='offer-alert-item';
      const title=document.createElement('strong');title.textContent=(labels[alert.kind]||alert.kind)+': '+alert.title;
      const meta=document.createElement('p');meta.textContent=[alert.nola,alert.episode?'Episode '+alert.episode:null,alert.channel?'Channel '+alert.channel:null,alert.air_at?'Airs '+format(alert.air_at):null].filter(Boolean).join(' • ');
      const detail=document.createElement('p');detail.textContent=alert.detail;
      const notice=document.createElement('p');notice.textContent='Notice: '+format(alert.notice_at);
      const actions=document.createElement('div');actions.className='offer-alert-actions';
      const ack=document.createElement('button');ack.type='button';ack.className='primary';ack.textContent='Resolve for everyone';
      ack.addEventListener('click',async()=>{
        if(resolving||!window.confirm('Confirm the operational issue has been addressed. Resolve this alert for everyone?'))return;
        ack.disabled=true;resolving=true;
        try{
          const {data,error}=await state.supabase.from('program_offer_alerts').update({acknowledged_at:new Date().toISOString()}).eq('id',alert.id).is('acknowledged_at',null).select('id,acknowledged_at,resolved_by_name').single();
          if(error||!data)throw error||new Error('Resolution not saved');
          history=[{...alert,...data},...history.filter(item=>item.id!==alert.id)];alerts=alerts.filter(item=>item.id!==alert.id);render();if(!alerts.length&&dialog.open)dialog.close();
        }catch(e){window.alert('Could not resolve alert: '+e.message);ack.disabled=false}finally{resolving=false;await poll(true)}
      });
      if(showingHistory){const resolution=document.createElement('p');resolution.textContent='Resolved by '+(alert.resolved_by_name||'Not recorded (legacy alert)')+' on '+format(alert.acknowledged_at);actions.append(resolution);}else actions.append(ack);
      if(state.session?.user?.email?.toLowerCase()==='tpoirier@nmu.edu' && /^[a-f0-9]+$/i.test(alert.message_id)){const link=document.createElement('a');link.textContent='Original offer';link.href='https://mail.google.com/mail/u/?authuser=tpoirier%40nmu.edu#all/'+alert.message_id;link.target='_blank';link.rel='noopener noreferrer';actions.append(link)}
      card.append(title,meta,detail,notice,actions);list.append(card);
    }
  }
  async function poll(force=false){
    if(typeof state==='undefined'||!state.supabase)return;
    initUi();
    const user=state.session?.user?.id||null;
    if(user!==lastSession){lastSession=user;alerts=[];history=[];permitted=false;showingHistory=false;nextPoll=0;button.hidden=true;if(dialog.open)dialog.close();}
    button.hidden=!user||!permitted;
    if(!user||busy||(!force&&Date.now()<nextPoll))return;
    busy=true;nextPoll=Date.now()+interval;
    try{
      const {data:roles,error:roleError}=await state.supabase.from('wnmu_app_user_roles').select('app_key').eq('app_key','urgent_alerts').eq('is_active',true).limit(1);
      if(roleError)throw roleError;
      if(state.session?.user?.id!==user)return;
      permitted=Boolean(roles?.length);button.hidden=!permitted;
      if(!permitted){alerts=[];history=[];list.replaceChildren();if(dialog.open)dialog.close();return;}
      const {data,error}=await state.supabase.from('program_offer_alerts').select('id,message_id,kind,title,nola,episode,channel,air_at,notice_at,detail,acknowledged_at,resolved_by_name').order('created_at',{ascending:false});
      if(error)throw error;
      if(state.session?.user?.id!==user)return;
      const oldIds=new Set(alerts.map(a=>a.id));alerts=(data||[]).filter(a=>!a.acknowledged_at);history=(data||[]).filter(a=>a.acknowledged_at).sort((a,b)=>b.acknowledged_at.localeCompare(a.acknowledged_at));
      const hasNew=alerts.some(a=>!oldIds.has(a.id));if(hasNew)showingHistory=false;render();
      if(hasNew&&!dialog.open)dialog.showModal();
      if(!alerts.length&&!showingHistory&&dialog.open)dialog.close();
    }catch(e){console.warn('Urgent offer alerts unavailable:',e.message);button.textContent='Urgent alerts unavailable';permitted=false;button.hidden=true;alerts=[];history=[];list.replaceChildren();if(dialog.open)dialog.close();}
    finally{busy=false;}
  }
  document.addEventListener('DOMContentLoaded',()=>{poll(true);setInterval(()=>poll(),5000);});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll(true)});
  window.addEventListener('focus',()=>poll(true));
})();

import { discoverKubWallets, ensureKubNetwork, getUsdtStatus, formatUsdt, keccak256,
  unlockGoldenBlessingWithUsdt, mintRelicDirect, inscribeTrialDirect } from './web3-kub.js'
import { connectSolanaWallet, sendSolanaCrossChainSeal, solscanLink } from './web3-solana.js'
import { PATHS, RELICS, CHANNEL_SPIRITS, SPELLS, BASE_STATS, THRESHOLD_LIMITS, SPIRIT_CAST_MS, computePlayerStats, SaiyavetBattle } from './engine/relics-and-combat.js'
import { CastController } from './engine/cast-controller.js'
import { textSimilarity } from './engine/speech-matcher.js'
import { icon, yantra, linkQR } from './yantra-svg.js'
import { createEffects, compositeBoss } from './vfx-engine.js'
import { GameAudio } from './audio.js'

const $ = id => document.getElementById(id)
const all = selector => document.querySelectorAll(selector)
const set = (id,text) => {
  if ($(id).textContent !== String(text)) $(id).textContent = text
}
const list = value => value instanceof Map ? [...value.values()] : Object.values(value)
const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
const relics = list(RELICS)
const spirits = list(CHANNEL_SPIRITS)
const paths = list(PATHS)
const targetNames = new Map([...SPELLS, ...spirits].map(item => [item.id, item.nameTh]))
const VOICE_PREFS_KEY = 'saiyavet-voice-v1'
const loadVoicePrefs = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(VOICE_PREFS_KEY))
    const base = clamp(Number(saved?.base) || 0.45, THRESHOLD_LIMITS.voice.min, 0.90)
    const mode = ['standard', 'hall'].includes(saved?.mode) ? saved.mode : 'standard'
    return { base, mode }
  } catch { return { base: 0.45, mode: 'standard' } }
}
const voicePrefs = loadVoicePrefs()
const saveVoicePrefs = () => {
  try { localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(voicePrefs)) } catch {}
}
const audio = new GameAudio()
const cast = new CastController({
  onDuck: active => audio.setDucking(active),
  speechMode: voicePrefs.mode,
  allowUnfilteredSpeech: true,
  interimFuzzy: true,
})
const effect = createEffects($('effects'), $('arena-effects'))
const tones = {white:'#f5c451',dark:'#ff7386',hybrid:'#b58cff'}
const names = {white:'เพ่งกสิณสมาธิ',dark:'อาคมต้องห้าม',hybrid:'อาคมสองภพ'}
const signs = {lotus:['ประกบปลายนิ้วทั้งสองมือ','บัว'],fang:['ชูนิ้วชี้และก้อยทั้งสองมือ ไขว้ข้อมือ','เขี้ยว'],wing:['ชูนิ้วชี้และกลาง อีกมือกำไว้','ปีก']}
const percent = n => Math.round(n*100)+'%'
const uid = () => crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16)).join('-')
let path = 'white', spirit = spirits.find(s=>s.id==='suea-saming') || spirits[0]
let wallet='', profile, run, config={}, busy=false, noticeTimer
let catalog=[]
let evm=null, sol=null, victory=null, balanceRequest=0
const short = value => value.slice(0,6)+'…'+value.slice(-4)
const sameAddress = (a,b) => !!a && a.toLowerCase()===b?.toLowerCase()
const networkName = () => config.chainId===96 ? 'KUB Mainnet' : 'KUB Testnet'
const deployed = () => config.chainId===96 && /^0x[0-9a-f]{40}$/i.test(config.contractAddress) && BigInt(config.contractAddress)!==0n
const ready = () => deployed() && evm?.mainnet && sameAddress(evm.address,wallet)
const kubLink = hash => 'https://www.kubscan.com/tx/'+hash
const validHash = hash => /^0x[a-f0-9]{64}$/i.test(hash)
function notice(message) {
  set('toast',message)
  clearTimeout(noticeTimer)
  noticeTimer=setTimeout(()=>set('toast',''),4000)
}
async function api(route, payload) {
  const res = await fetch('/api/saiyavet/'+route, {
    ...(payload ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)} : {}),
    signal:AbortSignal.timeout(18000)
  })
  const body = await res.json()
  if (!res.ok || body.ok===false || body.error) throw Object.assign(new Error('Request failed'),{code:body.error,status:res.status})
  return body
}
function view(id) {
  for (const section of all('main>section')) section.hidden=section.id!==id
  window.scrollTo(0,0)
  $(id).tabIndex=-1
  $(id).focus({preventScroll:true})
}
for (const el of all('[data-icon]')) el.innerHTML=icon(el.dataset.icon)
for (const frame of all('.framed')) {
  frame.insertAdjacentHTML('beforeend',`<i class="corner">${icon('corner')}</i>`.repeat(4))
}
document.querySelector('.halo').innerHTML=yantra('SAIYAVET')
function renderMute() {
  const muted=audio.isMuted()
  const btn=$('muteBtn')
  btn.setAttribute('aria-pressed',String(muted))
  btn.querySelector('i').innerHTML=icon(muted?'soundOff':'soundOn')
  btn.querySelector('span').textContent=muted?'ปิดเสียง':'เสียง'
}
renderMute()
$('muteBtn').onclick=()=>{
  audio.setMuted(!audio.isMuted())
  if(!audio.isMuted()) audio.unlock()
  renderMute()
}
window.addEventListener('pointerdown',()=>audio.unlock(),{once:true})
window.addEventListener('keydown',()=>audio.unlock(),{once:true})
const bossImage = new Image()
bossImage.onerror=()=>all('.demon').forEach(el=>el.innerHTML=icon('dark'))
bossImage.onload=()=>compositeBoss(bossImage,all('.demon'))
bossImage.src='./assets/art/boss-thao-ngao-laeng.png'
$('tiger').onerror=()=>{ $('tiger').style.display='none' }
function options(id,items,select) {
  for (const item of items) {
    const button=document.createElement('button')
    button.type='button'
    button.dataset.id=item.id
    button.style.setProperty('--tone',tones[item.id] || item.color || '#f5c451')
    button.innerHTML=icon(item.id)+`<span>${item.nameTh.split(' · ')[0]}</span><i class="selected">${icon('check')}</i>`
    if (names[item.id]) button.insertAdjacentHTML('beforeend',`<small>${names[item.id]}</small>`)
    button.onclick=()=>{ select(item); selection() }
    $(id).append(button)
  }
}
options('paths',paths,p=>path=p.id)
options('spirits',spirits,s=>spirit=s)
function selection() {
  for(const el of all('#setup [data-id]')) el.setAttribute('aria-pressed',String([path,spirit.id].includes(el.dataset.id)))
  set('description',PATHS[path].description)
  set('buff',spirit.nameTh+' · '+spirit.buffSummaryTh)
}
selection()
$('guide').innerHTML=Object.entries(signs).map(([id,[help,label]])=>
  `<button data-sign="${id}" title="${help}">${icon(id)}${label}</button>`).join('')

for (const button of all('[data-sign]')) button.onclick=()=>set('progress',button.title)

function save() {
  all('.taba').forEach(el=>el.textContent=profile.taba)
  try { localStorage.setItem(profile.key, JSON.stringify(profile)) }
  catch { notice('ไม่สามารถบันทึกความคืบหน้าบนอุปกรณ์นี้ได้') }
}
function switchAccount() {
  const value=$('wallet').value.trim()
  $('wallet').value=value
  if(!/^0x[a-f0-9]{40}$/i.test(value) && value) return false
  if(profile && value===wallet) return true
  if (!sameAddress(value,evm?.address)) detachWallet()
  wallet=value
  catalog=[]
  const key='saiyavet:v1:'+(wallet.toLowerCase()||'guest')
  let stored
  try { stored=JSON.parse(localStorage.getItem(key)) } catch {}
  const owned=relics.filter(r=>stored?.owned?.includes(r.id)).map(r=>r.id)
  const account=profile={key,owned,mints:stored?.mints || {},pending:stored?.pending || [],
    goldenBlessing:false,goldenBlessingTx:null,solanaSeals:[],kubTxHashes:[],equipped:owned.filter(id=>stored?.equipped?.includes(id)),
    taba:Math.max(0,Number(stored?.taba)||0),runId:stored?.runId || uid()}
  save()
  renderWallet()
  if(wallet) {
    retryProofs(account)
    api('relics?wallet='+encodeURIComponent(wallet)).then(data=>{
      if(profile!==account) return
      if(Number.isFinite(data.tabaBalance)) profile.taba=data.tabaBalance
      applyProofs(data)
      catalog=data.relicsCatalog || []
      const items=list(data.ownedRelics || data.relics || [])
      profile.owned=[]
      for(const r of relics) {
        if(items.some(i=>(i.relicId || i.id || i)===r.id) && !profile.owned.includes(r.id)) profile.owned.push(r.id)
      }
      profile.equipped=profile.equipped.filter(id=>profile.owned.includes(id))
      run?.battle.setEquippedRelics(profile.equipped)
      updateStats()
      save()
      if($('shrine').open) { renderShrine(); refreshBalance() }
    }).catch(()=>{if(profile===account) notice('โหลดของขลังไม่สำเร็จ ใช้ข้อมูลที่บันทึกไว้ในเครื่อง')})
  }
  return true
}
switchAccount()
$('wallet').onchange=switchAccount
api('config').then(data=>{
  config=data
  set('network',networkName())
  renderWallet()
  if($('shrine').open) { renderShrine(); refreshBalance() }
}).catch(()=>notice('เชื่อมต่อเครือข่ายไม่ได้ ยังเล่นแบบผู้เยี่ยมชมได้'))
$('openShrine').onclick=()=>{
  if(!$('intro').hidden && !switchAccount()) return $('wallet').reportValidity()
  if(run) run.pause=performance.now()
  set('feedback',wallet?'':'ผู้เยี่ยมชม · ของขลังจะบันทึกในเครื่องเท่านั้น')
  renderShrine()
  $('shrine').showModal()
  $('shrine').scrollTop=0
  set('goldStatus','')
  refreshBalance()
}
$('close').onclick=()=>$('shrine').close()
$('shrine').oncancel=e=>{ if(busy) e.preventDefault() }
$('shrine').onclose=()=>{
  if(run?.pause) {
    run.offset+=performance.now()-run.pause
    run.pause=0
  }
}
const labels={dmgPct:'DMG',atkPct:'ATK',defPct:'DEF',critPct:'Crit',mpBonus:'MP',
  shadowReductionPct:'ลดเงา',summonBonusPct:'Summon',voiceThresholdDelta:'Voice',mudraThresholdDelta:'Mudra'}
function renderShrine() {
  $('relics').replaceChildren()
  for(const r of relics) {
    const cost=catalog.find(item=>item.id===r.id)?.tabaCost ?? r.costTaba
    const owned=profile.owned.includes(r.id), equipped=profile.equipped.includes(r.id)
    const card=document.createElement('article')
    const badges=Object.entries(r.stats||{}).filter(([,n])=>n).map(([key,n])=>
      `<span>${labels[key]||key} ${n>0?'+':''}${typeof n==='number' && Math.abs(n)<1 ? percent(n) : n+(key.endsWith('Pct')?'%':'')}</span>`).join('')
    card.innerHTML=`<div class="art"><i hidden>${icon(r.id)}</i><img alt=""></div>
      <h3>${r.nameTh}</h3><small>${r.loreTh}</small>
      <div class="badges">${badges}</div><button></button>`
    const img=card.querySelector('img')
    img.onerror=()=>{ img.hidden=true; img.previousElementSibling.hidden=false }
    img.src=r.image || './assets/art/relic-'+r.id+'.png'
    const button=card.querySelector('button')
    button.disabled=busy || (!owned && profile.taba<cost)
    button.textContent=equipped?'ถอดออก':owned?'สวมใส่':'หลอมอาคม · '+cost+' ตบะ'
    button.setAttribute('aria-label',button.textContent+' '+r.nameTh)
    if(owned) button.setAttribute('aria-pressed',String(equipped))
    button.onclick=async()=>{
      if(busy) return
      if(owned) {
        const next=equipped ? profile.equipped.filter(id=>id!==r.id) : [...profile.equipped,r.id]
        run?.battle.setEquippedRelics(next)
        profile.equipped=next
        updateStats()
        audio.play('seal-tick',{volume:0.75})
        set('feedback',r.nameTh+(equipped?' · ถอดแล้ว':' · สวมใส่แล้ว'))
      } else {
        busy=true
        $('close').disabled=true
        renderShrine()
        set('feedback','กำลังหลอมอาคม '+r.nameTh+'…')
        try {
          const mint=wallet ? await api('mint-relic',{wallet,relicId:r.id,tabaSpent:cost,runId:profile.runId+':'+r.id}) : null
          if (mint?.chainStatus==='relayed' && validHash(mint.txHash) && config.chainId===96) {
            profile.mints[r.id]={txHash:mint.txHash}
          } else if (mint?.attestation?.message && mint.attestationSignature && mint.chainStatus!=='relayed') {
            profile.mints[r.id]={attestation:mint.attestation,attestationSignature:mint.attestationSignature}
          }
          if (!profile.owned.includes(r.id)) profile.owned.push(r.id)
          profile.taba=mint?.tabaBalance ?? profile.taba-cost
          audio.play('relic-forge')
          set('feedback','หลอมอาคมสำเร็จ · '+r.nameTh+(!wallet?' · บันทึกในเครื่อง':mint.simulated?' · โหมดจำลอง':''))
        } catch { set('feedback','ยังยืนยันการหลอมอาคมไม่ได้ แต้มตบะยังอยู่ครบ') }
        finally { busy=false; $('close').disabled=false }
      }
      save()
      renderShrine()
      $('relics').children[relics.indexOf(r)].querySelector('button').focus({preventScroll:true})
    }
    const mint=profile.mints[r.id]
    if (owned && mint?.txHash && validHash(mint.txHash)) {
      const link=document.createElement('a')
      link.href=kubLink(mint.txHash)
      link.target='_blank'
      link.rel='noopener noreferrer'
      link.textContent='ดูใน KUBScan ↗'
      card.append(link)
    } else if (owned && mint?.attestation && ready() && config.selfSubmit!==false && !mint.attestation.devKey) {
      const send=document.createElement('button')
      send.className='selfMint'
      send.textContent='ส่งเข้ากระเป๋า KUB Mainnet ทันที (Self-Mint)'
      send.disabled=busy
      send.onclick=()=>chainAction('feedback',async step=>{
        const txHash=await mintRelicDirect(evm.provider,wallet,config,mint,step)
        profile.mints[r.id]={txHash}
        await recordProof({kind:'kub-tx',txHash,runId:mint.attestation.message.runId})
        step('ส่งเข้ากระเป๋าแล้ว · '+r.nameTh)
      })
      card.append(send)
    }
    $('relics').append(card)
  }
}

function computeStatsWithBlessing(equipped,active,base=computePlayerStats(equipped,active)) {
  if (!profile?.goldenBlessing) return base
  return {...base,dmgMult:base.dmgMult+0.15,critChance:Math.min(1,base.critChance+0.10),
    maxMp:base.maxMp+20,voiceThreshold:Math.max(THRESHOLD_LIMITS.voice.min,base.voiceThreshold-0.05)}
}

// The engine assigns fresh stats on start, gear changes and spirit expiry.
// Apply bonuses before it calculates the MP delta, exactly once per assignment.
class PlayerBattle extends SaiyavetBattle {
  set stats(base) { this.playerStats=computeStatsWithBlessing(this.equippedRelics,this.activeSpirit,base) }
  get stats() { return this.playerStats }
}

function effectiveVoiceThreshold(stats = computeStatsWithBlessing(profile?.equipped || [], run?.active || null)) {
  const bonus = Math.round((stats.voiceThreshold - BASE_STATS.voiceThreshold) * 100) / 100
  const eff = clamp(Math.round((voicePrefs.base + bonus) * 100) / 100, THRESHOLD_LIMITS.voice.min, THRESHOLD_LIMITS.voice.max)
  return { eff, bonus }
}
function renderVoiceControls(eff, bonus) {
  if ($('voiceSlider')) $('voiceSlider').value = String(Math.round(voicePrefs.base * 100))
  set('voicePct', percent(eff) + (bonus < 0 ? ` (${percent(bonus)})` : ''))
  if ($('voiceMark')) $('voiceMark').style.left = clamp(Math.round(eff * 100), 2, 98) + '%'
  $('modeStd')?.setAttribute('aria-pressed', String(voicePrefs.mode === 'standard'))
  $('modeHall')?.setAttribute('aria-pressed', String(voicePrefs.mode === 'hall'))
  if ($('calMicBtn')) $('calMicBtn').hidden = voicePrefs.mode !== 'hall'
}
function resetVoiceMeter() {
  if ($('voiceFill')) { $('voiceFill').style.width = '0%'; $('voiceFill').classList.remove('ok') }
  if ($('voiceHint')) $('voiceHint').classList.remove('ok')
  set('voiceHint', 'ลดเกจลงหากพูดแล้วท่าไม่ออก')
}
function updateStats(active=run?.active) {
  const stats=computeStatsWithBlessing(profile.equipped,active || null)
  const { eff, bonus } = effectiveVoiceThreshold(stats)
  cast.updateThresholds({voiceThreshold:eff,mudraThreshold:stats.mudraThreshold})
  const values={Voice:percent(eff),Mudra:percent(stats.mudraThreshold),
    Crit:percent(stats.critChance),DMG:percent(stats.dmgMult),MP:stats.maxMp,DEF:percent(stats.defReduction)}
  $('stats').innerHTML=Object.entries(values).map(([k,v])=>`<span>${k} ${v}</span>`).join('')
  set('gear',relics.filter(r=>profile.equipped.includes(r.id)).map(r=>r.nameTh).join(' · ') || 'ยังไม่สวมของขลัง')
  renderVoiceControls(eff, bonus)
  if(run?.practice) updateTelemetry(stats, eff)
}
function setDrill(target=null) {
  if(run) run.drill=target
  if(!target) {
    set('drillName','โหมดฝึกอิสระ · เลือกท่าด้านล่างเพื่อปักหมุดฝึก')
    set('drillRecipe','ประสานมุทราหรือพูดคำร่ายใดก็ได้ เพื่อทดสอบเอฟเฟกต์และเกณฑ์ความเหมือน')
    set('drillChant','')
    return
  }
  set('drillName',target.nameTh+(target.nameEn?' · '+target.nameEn:''))
  set('drillRecipe','มุทรา: '+target.sealSeq.map(k=>signs[k]?.[1] || k).join(' → '))
  set('drillChant','คำร่าย: “'+target.chantTh+'”'+(target.chantEn?' / “'+target.chantEn+'”':''))
}
function updateTelemetry(stats=computeStatsWithBlessing(profile.equipped,run?.active || null), eff=effectiveVoiceThreshold(stats).eff) {
  if(!run?.practice) return
  const t=run.tel
  const mudraLabel=t.mudraId ? (signs[t.mudraId]?.[1] || t.mudraId)+' '+percent(t.mudraScore) : 'รอท่ามือ'
  const voiceLabel=t.speechText ? `“${t.speechText.slice(0,14)}” ${percent(t.speechScore)}` : 'รอเสียง'
  set('telHands',`มือ ${t.hands}/2`)
  set('telMudra',`${mudraLabel} · เกณฑ์ ${percent(stats.mudraThreshold)}`)
  set('telVoice',`${voiceLabel} · เกณฑ์ ${percent(eff)}`)
  set('telCount',`ร่าย ${run.practiceCasts} · อาคมสมบูรณ์ ${run.practiceEmpowered}`)
  $('telHands').classList.toggle('ok',t.hands===2)
  $('telMudra').classList.toggle('ok',!!t.mudraId && t.mudraScore>=stats.mudraThreshold)
  $('telVoice').classList.toggle('ok',t.speechMatched || t.speechScore>=eff)
}
function renderPracticeSpirits() {
  const host=$('practiceSpirits')
  host.replaceChildren()
  for(const s of spirits) {
    const button=document.createElement('button')
    button.type='button'
    button.style.setProperty('--tone',s.color)
    button.textContent=s.nameTh
    button.setAttribute('aria-pressed',String(run?.active===s.id))
    button.onclick=()=>{
      if(!run?.practice) return
      setDrill(s)
      channel(s.id)
    }
    host.append(button)
  }
}
function devices(id,start,stop) {
  const button=$(id)
  button.onclick=async()=>{
    const current=run
    if(!current) return
    if(button.getAttribute('aria-pressed')==='true') {
      stop()
      button.setAttribute('aria-pressed','false')
      return
    }
    button.disabled=true
    try {
      const result=await start()
      if(current!==run) { stop(); return }
      if(result===false || result?.ok===false) throw new Error()
      button.setAttribute('aria-pressed','true')
    } catch {
      if(run===current) notice('เปิดอุปกรณ์ไม่ได้ ตรวจสอบสิทธิ์หรือใช้ปุ่มคาถา')
    } finally { button.disabled=false }
  }
}
devices('camBtn',()=>cast.startCamera($('camera')),()=>cast.stopCamera())
devices('micBtn',()=>cast.startMic(),()=>{cast.stopMic(); $('level').value=0; set('speech','เปิดไมค์เพื่อร่ายคาถา'); resetVoiceMeter()})
$('voiceSlider').oninput=()=>{
  voicePrefs.base = clamp(Number($('voiceSlider').value) / 100, THRESHOLD_LIMITS.voice.min, 0.90)
  saveVoicePrefs()
  updateStats()
  const { eff } = effectiveVoiceThreshold()
  if ($('voiceHint')) {
    $('voiceHint').classList.remove('ok')
    set('voiceHint', `ตั้งเกณฑ์ความเหมือน ${percent(eff)} · ลองพูดชื่อคาถา`)
  }
}
for (const btn of all('[data-vmode]')) {
  btn.onclick = async () => {
    const mode = btn.dataset.vmode === 'hall' ? 'hall' : 'standard'
    if (voicePrefs.mode === mode) return
    voicePrefs.mode = mode
    saveVoicePrefs()
    updateStats()
    set('speech', mode === 'hall' ? 'สลับเป็นโหมดกรองฮอลล์…' : 'สลับเป็นโหมดไมค์ปกติ…')
    const result = await cast.setSpeechMode(mode)
    if (result?.ok === false) $('micBtn').setAttribute('aria-pressed', 'false')
  }
}
$('calMicBtn').onclick=()=>{
  if (cast.calibrateMic()) {
    set('speech','กำลังวัดเสียงพื้นหลัง 2 วินาที (โปรดเงียบสักครู่)…')
  } else {
    notice('กรุณาเปิดไมค์ในโหมดกรองฮอลล์ก่อนคาลิเบรต')
  }
}
function stop() {
  run=null
  effect.cancelAll?.()
  cast.stopCamera()
  cast.stopMic()
  $('camera').srcObject=null
  $('level').value=0
  resetVoiceMeter()
  for(const id of ['camBtn','micBtn']) $(id).setAttribute('aria-pressed','false')
}
function channel(id, source='manual') {
  if(!run || run.pause) return
  const selected=spirits.find(s=>s.id===id) || spirit
  const now=performance.now()
  if(run.practice) {
    // A new drill cast replaces the previous preview. The real arena enforces MP and recovery below.
    run.practiceStrike={at:now-run.offset+selected.impactMs,spiritId:selected.id}
    set('action','[ซ้อม] ประทับร่าง '+selected.nameTh+' · '+selected.buffSummaryTh)
  } else {
    const result=run.battle.castSpirit(selected.id,{now:now-run.offset,source})
    if(!result.ok) {
      if(result.reason==='mp') set('action','MP ไม่พอสำหรับอัญเชิญ · ใช้ 25 MP')
      return
    }
    run.spiritVisualUntil=now+SPIRIT_CAST_MS
    set('action','อัญเชิญ '+selected.nameTh)
  }
  audio.play(selected.id)
  effect(document.querySelector('.target'),selected.id,selected.nameTh,selected.color)
  run.active=selected.id
  aura(selected)
  updateStats()
  if(run.practice) renderPracticeSpirits()
}
$('channel').onclick=()=>{
  if(run?.practice) setDrill(spirit)
  cast.manualCast(spirit.id)
}
function attempt(e) {
  if(!run || run.pause) return
  if(e.spiritId && !e.spellId) {
    if(e.upgrade) return
    if(run.practice) setDrill(spirits.find(s=>s.id===e.spiritId) || spirit)
    return channel(e.spiritId,e.source)
  }
  const spell=SPELLS.find(s=>s.id===e.spellId)
  if(!spell) return
  if(run.practice) {
    const stats=computeStatsWithBlessing(profile.equipped,run.active || null)
    const crit=Math.random()<stats.critChance
    if(!e.upgrade) {
      run.history.push(spell.id)
      run.practiceCasts++
    }
    if(e.empowered) run.practiceEmpowered++
    audio.play(spell.id)
    if(e.empowered) audio.play('empowered',{volume:0.9})
    if(crit) audio.play('crit',{volume:0.85})
    set('action','[ซ้อม] '+spell.nameTh+(e.empowered?' · อาคมสมบูรณ์ ×2':'')+(crit?' · คริติคอล':''))
    effect(document.querySelector('.target'),spell.id,spell.nameTh,tones[spell.path],{empowered:!!e.empowered,crit,source:e.source})
    updateTelemetry(stats)
    return
  }
  const result=run.battle.castSpell(spell.id,{empowered:!!e.empowered,source:e.source || 'manual',spiritId:run.active})
  if(result===false || result?.ok===false) {
    set('action',result?.reason==='cooldown' ? 'รออีก '+Math.ceil(result.remainingMs/1000)+' วินาที' : 'MP ไม่พอ · ใช้เพ่งกสิณเพื่อฟื้นพลัง')
    return
  }
  if(!result.upgraded) {
    run.history.push(spell.id)
    run.sources.add(spell.kind==='summon'?'summon':e.source==='speech'?'voice':e.source)
    if(spell.kind==='shield') run.shields++
  }
  if(e.empowered) run.combos++
  audio.play(spell.id)
  if(e.empowered) audio.play('empowered',{volume:0.9})
  if(result.crit) audio.play('crit',{volume:0.85})
  if(result.interrupted) audio.play('parry',{volume:0.95})
  set('action',spell.nameTh+(e.empowered?' · ผสานพลัง':'')+(result.interrupted?' · หยุดการโจมตี':'')+(result.crit?' · คริติคอล':''))
  effect(document.querySelector('.target'),spell.id,spell.nameTh,tones[spell.path],{empowered:!!e.empowered,crit:!!result.crit,source:e.source})
  if(result.interrupted) effect(document.querySelector('.target'),'boss-parry','ปัดอาคม!',tones.white)
}
cast.onEvent(e=>{
  if(!run || run.pause) return
  switch(e.type) {
    case 'cast': attempt(e); break
    case 'mudra-live':
      run.tel.hands=e.hands ?? 0
      run.tel.mudraId=e.id ?? null
      run.tel.mudraScore=e.score ?? 0
      if(run.practice) updateTelemetry()
      break
    case 'speech': {
      set('speech',e.transcript || e.text || '…')
      const { eff } = effectiveVoiceThreshold()
      let sim=e.matchedId ? (e.similarity || 1) : (e.bestSimilarity || 0)
      let targetId=e.matchedId || e.bestId || null
      if(!sim && run.drill) {
        const al=[...(run.drill.aliases || []),run.drill.chantTh,run.drill.chantEn].filter(Boolean)
        sim=al.length ? Math.max(...al.map(a=>textSimilarity(e.text || '',a))) : 0
        targetId=run.drill.id
      }
      const targetName=targetId ? (targetNames.get(targetId) || targetId) : ''
      if($('voiceFill')) {
        $('voiceFill').style.width=clamp(Math.round(sim*100),0,100)+'%'
        $('voiceFill').classList.toggle('ok',!!e.matchedId)
      }
      if($('voiceHint')) $('voiceHint').classList.toggle('ok',!!e.matchedId)
      set('voiceHint',e.matchedId
        ? `✓ ร่าย ${targetName} (${percent(sim)} ≥ ${percent(eff)})`
        : targetName && sim>0
          ? `ใกล้เคียง ${targetName} ${percent(sim)} (เกณฑ์ ${percent(eff)})`
          : 'ไม่ได้ยินชื่อคาถา · ลองพูดช้าลงหรือลดเกจ')
      run.tel.speechText=e.text || e.transcript || ''
      run.tel.speechScore=sim
      run.tel.speechMatched=!!e.matchedId
      if(run.practice) updateTelemetry()
      break
    }
    case 'mic-level': $('level').value=e.level ?? e.value ?? 0; break
    case 'status':
      if(e.message) set('action',e.message)
      if(e.channel==='speech' || (e.channel==='mic' && ['calibrated','denied','unsupported','error','ended'].includes(e.state))) {
        if(e.message) set('speech',e.message)
      }
      if(e.channel==='speech' && ['unavailable','denied','error'].includes(e.state)) {
        if($('voiceHint')) $('voiceHint').classList.remove('ok')
        set('voiceHint',e.state==='unavailable' ? 'เบราว์เซอร์นี้สั่งเสียงไม่ได้ · ใช้ท่ามือหรือปุ่ม 1–8' : e.message)
      }
      if(['off','failed','denied','error'].includes(e.state) && ['camera','mic'].includes(e.channel)) {
        $(e.channel==='mic'?'micBtn':'camBtn').setAttribute('aria-pressed','false')
      }
      break
    case 'seal-progress': {
      const seq=e.buffer || []
      if(e.stage==='accepted') audio.play('seal-tick',{volume:0.7})
      for(const el of all('[data-sign]')) el.classList.toggle('lit',seq.includes(el.dataset.sign) || e.seal===el.dataset.sign)
      set('progress',seq.length ? Array.from(seq,s=>signs[s]?.[1] || s).join(' → ') : (e.stage==='reset' ? 'ล้างลำดับท่าแล้ว · พร้อมร่ายใหม่' : ''))
      break
    }
    case 'meditate-progress': set('progress','สมาธิ '+percent(e.progress || 0)); break
  }
})
function spells() {
  $('spells').replaceChildren()
  SPELLS.forEach((s,index)=>{
    const button=document.createElement('button')
    button.style.setProperty('--tone',tones[s.path] || tones[path])
    const sequence=s.sealSeq.map(k=>signs[k]?.[1] || k).join(' · ')
    button.innerHTML=`<kbd>[${index+1}] ${s.mpCost} MP</kbd>${s.nameTh}<small>${sequence}</small>${s.chantTh!==s.nameTh?'<small>“'+s.chantTh+'”</small>':''}`
    button.onclick=()=>{
      if(run?.practice) setDrill(s)
      cast.manualCast(s.id)
    }
    $('spells').append(button)
  })
}
window.addEventListener('keydown',e=>{
  if(!run || $('shrine').open || run.pause || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
  if(/^[1-8]$/.test(e.key)) $('spells').children[Number(e.key)-1]?.click()
})
async function direct(current,state,ratio) {
  current.directing=true
  try {
    const data=await api('boss-director',{path,attackCount:current.history.length-current.shields,
      shieldCount:current.shields,comboCount:current.combos,shadow:state.player.shadow,hpPct:Math.round(ratio*100)})
    if(run===current) set('taunt',data.tauntTh || data.taunt || data.messageTh || '')
  } catch { /* Keep the local taunt available offline. */ }
  finally { current.directing=false }
}
function bar(id,label,value,max) {
  $(id+'Bar').style.transform='scaleX('+Math.min(1,Math.max(0,value/max))+')'
  set(id==='boss'?'bossHP':id,label+Math.ceil(value)+' / '+Math.ceil(max))
}
function tick(now) {
  if(!run) return
  if(run.pause || now-run.last<48) return requestAnimationFrame(tick)
  run.last=now
  if(run.practice) {
    if(run.practiceStrike && now-run.offset>=run.practiceStrike.at) {
      const hit=run.practiceStrike
      run.practiceStrike=null
      run.history.push(hit.spiritId)
      run.practiceCasts++
      updateTelemetry()
    }
    $('hpBar').style.transform='scaleX(1)'
    $('mpBar').style.transform='scaleX(1)'
    set('hp','HP ∞ (โหมดซ้อม)')
    set('mp','MP ∞ (โหมดซ้อม)')
    set('shadow','เงา 0% (ไม่สะสมในโหมดซ้อม)')
    set('earned','โหมดซ้อม · ไม่สะสมตบะ')
    $('channel').setAttribute('aria-pressed',String(run.active===spirit.id))
    $('tiger').hidden=!(run.active==='suea-saming')
    const stage=Math.min(8,1+run.history.length)
    if(run.stage!==stage) {
      run.stage=stage
      $('sigil').innerHTML=yantra(run.id,stage)
      $('sigil').firstChild.setAttribute('viewBox',stage<2?'-60 -60 120 120':stage<4?'-115 -115 230 230':stage<6?'-180 -180 360 360':'-250 -250 500 500')
    }
    requestAnimationFrame(tick)
    return
  }
  run.battle.tick(now-run.offset)
  const state=run.battle.getState()
  const {player,boss,spiritHit}=state
  const victory=state.status==='victory'
  if(spiritHit && run.lastSpiritHitAt!==spiritHit.at) {
    run.lastSpiritHitAt=spiritHit.at
    run.history.push(spiritHit.spiritId)
    run.sources.add('summon')
    if(victory) run.finishAfter=run.spiritVisualUntil
  }
  bar('boss','',boss.hp,boss.maxHp)
  if(victory || state.status==='defeat') {
    if(victory && now<run.finishAfter) return requestAnimationFrame(tick)
    finish(victory,state,now-run.offset)
    return
  }
  bar('hp','HP ',player.hp,player.maxHp)
  bar('mp','MP ',player.mp,player.maxMp)
  const warning=boss.telegraph
  if(warning && !run.wasTelegraphing) audio.play('boss-telegraph',{volume:0.85})
  run.wasTelegraphing=!!warning
  if(Number.isFinite(run.prevHp) && player.hp<run.prevHp-0.5) {
    audio.play('boss-hit',{volume:0.9})
    effect(document.querySelector('.player'),'boss-strike','เงาแล้งฟาด','#dc2626',{bossStrike:true})
  }
  run.prevHp=player.hp
  set('warning',warning ? warning.nameTh+' · ใช้เกราะหรืออัญเชิญทันที' : '')
  if(run.lastTaba!==player.taba) {
    run.lastTaba=player.taba
    set('earned','ตบะในศึก +'+player.taba)
  }
  set('shadow','เงา '+Math.round(player.shadow)+'%'+(player.shieldUntil>state.now?' · เกราะทำงาน':''))
  const active=player.activeSpirit
  if(run.active!==active) { run.active=active; updateStats(); aura(spirits.find(s=>s.id===active) || spirit) }
  $('channel').setAttribute('aria-pressed',String(active===spirit.id))
  $('tiger').hidden=!(active==='suea-saming')
  const stage=Math.min(8,1+run.history.length)
  if(run.stage!==stage) {
    run.stage=stage
    $('sigil').innerHTML=yantra(run.id,stage)
    $('sigil').firstChild.setAttribute('viewBox',stage<2?'-60 -60 120 120':stage<4?'-115 -115 230 230':stage<6?'-180 -180 360 360':'-250 -250 500 500')
  }
  if(now>run.nextTaunt && !run.directing) {
    run.nextTaunt=now+14000
    direct(run,state,boss.hp/boss.maxHp)
  }
  requestAnimationFrame(tick)
}
function aura(s) {
  $('aura').style.setProperty('--tone',s.color)
  $('aura').innerHTML=yantra(s.id,8,s.color)
}
function startSession({practice=false,keepDevices=false}={}) {
  if(!keepDevices && (!switchAccount() || run)) return
  effect.cancelAll?.()
  const wasRunning=!!run
  const battle=new PlayerBattle({path,equippedRelics:profile.equipped})
  const start=performance.now()
  if(!practice) battle.start(start)
  run={id:uid(),battle,practice,start,offset:0,pause:0,last:0,nextTaunt:0,history:[],sources:new Set(),shields:0,combos:0,active:null,
    drill:null,practiceCasts:0,practiceEmpowered:0,tel:{hands:0,mudraId:null,mudraScore:0,speechText:'',speechScore:0,speechMatched:false}}
  $('bossHUD').hidden=practice
  $('practiceHUD').hidden=!practice
  $('switchMode').textContent=practice?'เข้าสู่สังเวียนจริง':'ไปลานฝึกซ้อม'
  set('school',PATHS[path].nameTh.split(' · ')[0]+(practice?' · ซ้อม':''))
  set('channel','อัญเชิญ '+spirit.nameTh)
  set('earned',practice?'โหมดซ้อม · ไม่สะสมตบะ':'ตบะในศึก +0')
  set('chant',spirit.sealSeq.map(s=>signs[s][1]).join(' · ')+' / '+spirit.chantTh)
  set('taunt','เจ้าจะผนึกเงาของข้าได้หรือ')
  set('warning','')
  set('action',practice?'โหมดซ้อม: เปิดกล้อง/ไมค์ หรือกดปุ่ม 1–8 เพื่อฝึกท่า':'กดคาถาหรือใช้ปุ่มตัวเลขเพื่อร่าย')
  if (!keepDevices) {
    set('speech','เปิดไมค์เพื่อร่ายคาถา')
    resetVoiceMeter()
  }
  set('progress','แตะท่ามือเพื่อดูวิธีทำ')
  all('[data-sign]').forEach(el=>el.classList.remove('lit'))
  cast.resetSeals()
  cast.setPath(path)
  aura(spirit)
  spells()
  if(practice) {
    setDrill(null)
    renderPracticeSpirits()
  }
  updateStats()
  view('battle')
  if(!wasRunning) requestAnimationFrame(tick)
}
$('start').disabled=false
$('setup').onsubmit=e=>{
  e.preventDefault()
  startSession({practice:false})
}
$('practiceStart').onclick=()=>startSession({practice:true})
$('switchMode').onclick=()=>{
  if(!run) return
  startSession({practice:!run.practice,keepDevices:true})
}
$('clearDrill').onclick=()=>{ if(run?.practice) setDrill(null) }
$('resetSeals').onclick=()=>cast.resetSeals()
$('exit').onclick=()=>{stop();view('intro')}
$('again').onclick=()=>view('intro')
window.addEventListener('pagehide',()=>{ if(run) {stop();view('intro')} })

let resultId
async function finish(won,state,end) {
  const current=run
  resultId=current.id
  stop()
  audio.play(won?'victory':'defeat')
  const earned=wallet?0:Math.max(0,Math.floor(state.player.taba))
  profile.taba+=earned
  profile.runId=current.id
  save()
  const showSeal=seed=>{
    const svg=yantra(seed,won?8:current.stage,tones[path])
    $('seal').innerHTML=svg
    $('download').href='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
  }
  showSeal(JSON.stringify(state.yantraSeedInputs))
  $('receipt').hidden=true
  victory=won ? {wallet,runId:current.id,pathId:path,seed:keccak256(JSON.stringify(state.yantraSeedInputs)),
    scoreTaba:Math.floor(state.player.taba),trial:null,loading:true,seals:{}} : null
  $('solCluster').value='devnet'
  set('trialStatus','')
  set('solStatus','')
  renderVictory()
  set('reward',wallet?'':'ตบะ +'+earned)
  set('outcome',won?'VICTORY':'DEFEAT')
  set('title',won?'ผู้ผนึกเงาแล้ง':'เงาเข้าครอบงำ')
  set('lore',won?'ยันต์ของเจ้าได้ผนึกท้าวเงาแล้งลงแล้ว':'ตั้งสมาธิ สังเกตสัญญาณโจมตี แล้วร่ายเกราะป้องกันให้ทัน')
  set('record',won ? (wallet?'กำลังจารึกชัยชนะ…':'เล่นแบบผู้เยี่ยมชม · บันทึกยันต์ไว้ในเครื่องได้') : '')
  view('result')
  if(!won) return
  const request={wallet,path,bossId:0,sealMask:state.yantraSeedInputs.sealMask,
    durationMs:Math.max(1,Math.round(end-current.start)),runId:current.id}
  try {
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(state.yantraSeedInputs.chantIds.join('|')))
    request.chantHash='0x'+Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
    if(resultId!==current.id) return
    victory.trial={...request,path:paths.findIndex(p=>p.id===request.path),runId:keccak256('saiyavet:inscribe:'+current.id)}
    if(!request.wallet) return
    let data
    try {
      data=await api('inscribe',request)
    } catch(error) {
      // Legacy service validates input disciplines instead of schools.
      // Only an explicit pre-submission validation error permits a fallback.
      if(error.status!==400 || error.code!=='INVALID_PATH') throw error
      const [source]=current.sources
      const discipline=current.sources.size===1 && ['voice','mudra','summon'].includes(source) ? source : 'balanced'
      data=await api('inscribe',{...request,path:discipline})
    }
    if(wallet===request.wallet && Number.isFinite(data.tabaBalance)) {
      profile.taba=data.tabaBalance
      save()
      if($('shrine').open) renderShrine()
    }
    if(resultId!==current.id) return
    if(data.seed) { victory.seed=data.seed; showSeal(data.seed) }
    if(data.attestation?.message) victory.trial=data.attestation.message
    if(data.chainStatus==='relayed') victory.sent=true
    victory.scoreTaba=data.tabaEarned ?? victory.scoreTaba
    if(data.tabaEarned) set('reward',PATHS[request.path].nameTh+' · ตบะ +'+data.tabaEarned)
    const master=data.master || data.ai || data
    if(master.titleTh || master.title) set('title',master.titleTh || master.title)
    if(master.loreTh || master.lore) set('lore',master.loreTh || master.lore)
    const hash=data.txHash || data.transactionHash
    if(!/^0x[0-9a-f]{64}$/i.test(hash)) {
      set('record','บันทึกผลแล้ว · ยังไม่มีธุรกรรมที่ยืนยันบน '+networkName())
      return
    }
    const base=config.explorerUrl || config.explorerBaseUrl || (config.chainId===96?'https://www.kubscan.com':'https://testnet.kubscan.com')
    const link=new URL(data.explorerUrl || data.txUrl || '/tx/'+hash,base)
    if(link.protocol!=='https:' || !/(^|\.)kubscan\.(com|io)$/.test(link.hostname)) throw new Error()
    const simulated=data.simulated || data.mock || data.chainStatus?.includes('simulated')
    set('record',simulated?'ครูอาคม · โหมดจำลอง ยังไม่ได้ส่งธุรกรรมเข้าเครือข่าย':'คำจารึกจากครูอาคม')
    set('network',networkName()+(simulated?' · รหัสจำลอง':' · TX'))
    set('linkLabel',simulated?'ดูกระเป๋าใน KUBScan':'ดูธุรกรรมใน KUBScan')
    set('hash',hash)
    $('scan').href=link.href
    $('qr').innerHTML=linkQR(link.href)
    $('receipt').hidden=false
  } catch {
    if(resultId===current.id) set('record','ยังยืนยันการจารึกไม่ได้ · บันทึกยันต์ SVG ได้ตามปกติ')
  } finally {
    if(resultId===current.id) {
      victory.loading=false
      renderVictory()
    }
  }
}

function renderWallet() {
  const connected=evm?.mainnet && sameAddress(evm.address,wallet)
  $('connectWalletBtn').classList.toggle('connected',!!connected)
  set('connectWalletBtn',connected?short(wallet)+' · KUB 96':'เชื่อมกระเป๋า')
  $('switchKub').disabled=!evm || connected
  renderVictory()
}

function detachWallet() {
  evm?.cleanup()
  evm=null
  balanceRequest++
  renderWallet()
  if ($('shrine').open) { renderShrine(); renderAltar() }
}

function attachWallet(provider,address) {
  detachWallet()
  const session=evm={provider,address,mainnet:false,cleanup:()=>{
    provider.removeListener?.('accountsChanged',accountsChanged)
    provider.removeListener?.('chainChanged',chainChanged)
    provider.removeListener?.('disconnect',disconnect)
  }}
  function disconnect() {
    if (session!==evm) return
    detachWallet()
    notice('กระเป๋าเปลี่ยนแล้ว · เชื่อมต่อใหม่เพื่อส่งธุรกรรม')
  }
  function accountsChanged(accounts) {
    if (!sameAddress(address,accounts?.[0])) disconnect()
  }
  function chainChanged(id) {
    if (session!==evm) return
    session.mainnet=Number(id)===96
    renderWallet()
    if ($('shrine').open) { renderShrine(); refreshBalance() }
  }
  provider.on?.('accountsChanged',accountsChanged)
  provider.on?.('chainChanged',chainChanged)
  provider.on?.('disconnect',disconnect)
  return session
}

async function connectKub(provider) {
  if (busy) return
  busy=true
  set('walletStatus','ยืนยันในกระเป๋า…')
  try {
    const [address]=await provider.request({method:'eth_requestAccounts'})
    if (!/^0x[0-9a-f]{40}$/i.test(address)) throw new Error('ไม่พบที่อยู่กระเป๋า')
    if (run && !sameAddress(address,wallet)) throw new Error('กลับหน้าเลือกสายก่อนเปลี่ยนบัญชี')
    const session=attachWallet(provider,address)
    await ensureKubNetwork(provider,config)
    if (session!==evm) throw new Error('กรุณาเชื่อมต่อใหม่')
    session.mainnet=true
    $('wallet').value=sameAddress(wallet,address)?wallet:address
    switchAccount()
    renderWallet()
    $('walletModal').close()
  } catch (error) {
    set('walletStatus',errorMessage(error))
    renderWallet()
  } finally { busy=false; renderVictory() }
}

const scanWallets=discoverKubWallets(wallets=>{
  $('walletList').replaceChildren()
  if (!wallets.length) set('walletList','ไม่พบส่วนขยาย · เปิด KUB Wallet, MetaMask, Rabby หรือ OKX Wallet')
  for (const {info,provider} of wallets) {
    const button=document.createElement('button')
    button.textContent=info.rdns==='com.kubwallet'?'KUB Wallet':String(info.name).slice(0,50)
    button.onclick=()=>connectKub(provider)
    $('walletList').append(button)
  }
})
$('connectWalletBtn').onclick=()=>{
  if (busy) return
  if (run) run.pause=performance.now()
  $('manualAddress').value=wallet
  set('walletStatus',run?'ระหว่างเล่น เชื่อมต่อได้เฉพาะที่อยู่เดิม':'')
  scanWallets()
  renderWallet()
  $('walletModal').showModal()
}
$('walletModal').onclose=$('shrine').onclose
$('walletModal').oncancel=$('shrine').oncancel
$('closeWallet').onclick=()=>{ if (!busy) $('walletModal').close() }
$('switchKub').onclick=()=>connectKub(evm.provider)
$('manualForm').onsubmit=e=>{
  e.preventDefault()
  if (busy) return
  const value=$('manualAddress').value.trim()
  if (run && value!==wallet) return set('walletStatus','กลับหน้าเลือกสายก่อนเปลี่ยนบัญชี')
  detachWallet()
  $('wallet').value=value
  if (switchAccount()) $('walletModal').close()
}

function applyProofs(data) {
  if (data.goldenBlessing===true) profile.goldenBlessing=true
  if (validHash(data.goldenBlessingTx)) profile.goldenBlessingTx=data.goldenBlessingTx
  if (Array.isArray(data.solanaSeals)) profile.solanaSeals=data.solanaSeals.filter(s=>/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(s?.signature))
  if (Array.isArray(data.kubTxHashes)) profile.kubTxHashes=data.kubTxHashes
}

async function submitProof(account,proof) {
  const data=await api('record-proof',proof)
  if (account!==profile) return
  account.pending=account.pending.filter(item=>item.txHash!==proof.txHash)
  const wasBlessed=profile.goldenBlessing
  applyProofs(data)
  if (!wasBlessed && profile.goldenBlessing) activateBlessing(profile.goldenBlessingTx)
  save()
}
async function retryProofs(account) {
  for (const proof of account.pending) {
    if (!sameAddress(wallet,proof.wallet) || profile!==account) return
    try { await submitProof(account,proof) } catch { return }
  }
}
async function recordProof(fields) {
  const proof={wallet,...fields}
  profile.pending.push(proof)
  save()
  try { await submitProof(profile,proof) }
  catch { throw new Error('ส่งธุรกรรมแล้ว · จะบันทึกหลักฐานอีกครั้งเมื่อเปิดโปรไฟล์ใหม่ ไม่ต้องส่งซ้ำ') }
}

function errorMessage(error) {
  if (Number(error.code)===4001 || /reject|denied/i.test(error.message)) return 'ยกเลิกรายการแล้ว'
  return /[ก-๙]/.test(error.message) ? error.message : 'ทำรายการไม่ได้ · ตรวจสอบกระเป๋า เครือข่าย และค่าธรรมเนียม'
}

async function chainAction(status,action) {
  if (busy) return
  busy=true
  const controls=['close','again','openShrine','connectWalletBtn','solCluster']
  for (const id of controls) $(id).disabled=true
  $('bless').disabled=true
  if ($('shrine').open) {
    renderShrine()
    $(status).scrollIntoView?.({block:'nearest'})
  }
  renderVictory()
  let lastHash=''
  const step=(text,hash)=>{
    lastHash=hash || ''
    set(status,text+(hash?' · '+short(hash):''))
    if (hash && status==='goldStatus') showGoldProof(hash)
  }
  step('ตรวจสอบรายการในกระเป๋า…')
  try { await action(step) }
  catch (error) { set(status,errorMessage(error)+(lastHash?' · '+lastHash:'')) }
  finally {
    busy=false
    for (const id of controls) $(id).disabled=false
    renderVictory()
    if ($('shrine').open) { renderShrine(); refreshBalance() }
  }
}

function showGoldProof(hash) {
  $('goldProof').hidden=!validHash(hash)
  if (validHash(hash)) $('goldProof').href=kubLink(hash)
}
function renderAltar() {
  $('bless').disabled=busy || !ready() || !config.usdt || profile.goldenBlessing
  $('topUp').hidden=true
  showGoldProof(profile.goldenBlessingTx)
  set('bless',profile.goldenBlessing?'✓ รับบัฟถาวรแล้ว':'บูชาพานครู (0.01 USDT)')
  set('usdtBalance',!evm?.mainnet?'เชื่อมกระเป๋า KUB Mainnet จากแถบด้านบน':
    !deployed() || !config.usdt?'ยังไม่เปิดใช้งานสัญญา USDT':'กำลังตรวจสอบยอด USDT…')
}
function activateBlessing(txHash) {
  profile.goldenBlessing=true
  if (txHash) profile.goldenBlessingTx=txHash
  run?.battle.setEquippedRelics(profile.equipped)
  updateStats()
  save()
  renderAltar()
}
async function refreshBalance() {
  const id=++balanceRequest
  renderAltar()
  if (!ready() || !config.usdt) return
  try {
    const status=await getUsdtStatus(evm.provider,wallet,config)
    if (id!==balanceRequest) return
    if (status.blessed && !profile.goldenBlessing) activateBlessing()
    set('usdtBalance','ยอดคงเหลือ '+formatUsdt(status.balance,status.decimals)+' USDT')
    $('topUp').hidden=profile.goldenBlessing || status.balance>=status.price
  } catch (error) {
    if (id===balanceRequest) set('usdtBalance',errorMessage(error))
  }
}
$('bless').onclick=()=>chainAction('goldStatus',async step=>{
  const runId=keccak256('saiyavet:blessing:'+profile.runId)
  const txHash=await unlockGoldenBlessingWithUsdt(evm.provider,wallet,config,runId,step)
  activateBlessing(txHash)
  await recordProof({kind:'usdt-blessing',txHash,runId})
  step('รับพานครูทองคำแล้ว')
})

function renderVictory() {
  $('crossChain').hidden=!victory
  $('directTrial').hidden=!victory?.trial || victory.loading || victory.sent || !ready() ||
    (!!victory.wallet && !sameAddress(victory.wallet,wallet))
  $('directTrial').disabled=busy
  if (!victory) return
  const cluster=$('solCluster').value
  const saved=profile.solanaSeals.find(item=>item.runId===victory.runId && item.cluster===cluster)
  const link=victory.seals[cluster] || (saved && solscanLink(saved.signature,cluster))
  $('solProof').hidden=!link
  if (link) {
    $('solProof').href=link
    $('solQR').innerHTML=linkQR(link).replace('QR KUBScan','QR Solscan')
  }
  for (const button of all('[data-sol]')) button.disabled=busy
  set('solAccount',sol?sol.name+' · '+short(sol.address):'เชื่อมกระเป๋า Solana')
  const matches=wallet && (!victory.wallet || sameAddress(victory.wallet,wallet))
  $('stampSol').disabled=busy || victory.loading || !!link || !sol || !matches || !config.solana
  set('stampSol',!matches?'ระบุที่อยู่ KUB ของผู้เล่นเพื่อบันทึกผล':link?'✓ ประทับตราแล้ว':'ประทับตรามหาอาคมบน Solana')
}
$('directTrial').onclick=()=>chainAction('trialStatus',async step=>{
  const txHash=await inscribeTrialDirect(evm.provider,wallet,config,victory.trial,step)
  victory.sent=true
  set('network',networkName()+' · Direct TX')
  set('record','ยืนยันการจารึกแล้ว')
  set('hash',txHash)
  set('linkLabel','ดูธุรกรรมใน KUBScan')
  $('scan').href=kubLink(txHash)
  $('qr').innerHTML=linkQR(kubLink(txHash))
  $('receipt').hidden=false
  await recordProof({kind:'kub-tx',txHash,runId:victory.runId,seed:victory.seed,titleTh:$('title').textContent})
  step('บันทึกหลักฐานแล้ว')
})
$('solCluster').onchange=()=>{
  set('solStatus','')
  renderVictory()
}
for (const button of all('[data-sol]')) button.onclick=()=>chainAction('solStatus',async step=>{
  sol=await connectSolanaWallet(button.dataset.sol)
  step('เชื่อมต่อแล้ว · เลือกเครือข่ายเดียวกันในกระเป๋า')
})
$('stampSol').onclick=()=>chainAction('solStatus',async step=>{
  const {signature,cluster,explorerUrl}=await sendSolanaCrossChainSeal({
    ...sol,cluster:$('solCluster').value,cfg:config.solana,kubContract:config.contractAddress,
    kubSeed:victory.seed,pathId:victory.pathId,scoreTaba:victory.scoreTaba
  })
  victory.seals[cluster]=explorerUrl
  renderVictory()
  await recordProof({kind:'solana-seal',txHash:signature,cluster,solanaAddress:sol.address,
    runId:victory.runId,seed:victory.seed,titleTh:$('title').textContent})
  step('บันทึกตราข้ามภพแล้ว')
})

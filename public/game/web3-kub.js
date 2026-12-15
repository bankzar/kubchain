const mainnet = {
  chainId: '0x60', chainName: 'KUB Mainnet',
  rpcUrls: ['https://rpc.bitkubchain.io', 'https://rpc.kubchain.io'],
  blockExplorerUrls: ['https://www.kubscan.com'],
  nativeCurrency: { name: 'KUB', symbol: 'KUB', decimals: 18 }
}
const request = (provider, method, params = []) => provider.request({ method, params })
const address = /^0x[0-9a-f]{40}$/i
const hash = /^0x[0-9a-f]{64}$/i
const fail = message => { throw new Error(message) }

export function discoverKubWallets(onChange) {
  const wallets = new Map()
  const publish = () => onChange([...wallets.values()].sort((a,b) =>
    Number(b.info.rdns === 'com.kubwallet') - Number(a.info.rdns === 'com.kubwallet')))
  window.addEventListener('eip6963:announceProvider', ({detail}) => {
    if (!detail?.provider?.request || !detail.info?.name) return
    wallets.set(detail.provider, detail)
    publish()
  })
  return () => {
    window.dispatchEvent(new Event('eip6963:requestProvider'))
    const injected = window.ethereum
    for (const provider of injected?.providers || [injected]) {
      if (!provider?.request || wallets.has(provider)) continue
      const name = provider.isRabby ? 'Rabby' : provider.isOkxWallet ? 'OKX Wallet'
        : provider.isMetaMask ? 'MetaMask' : 'EVM Wallet'
      wallets.set(provider, {provider, info:{name}})
    }
    publish()
  }
}

export async function ensureKubNetwork(provider, cfg = {}) {
  const id = Number(cfg.chainId ?? 96)
  if (id !== 96) fail('รองรับธุรกรรมจากกระเป๋าบน KUB Mainnet เท่านั้น')
  const current = async () => Number(await request(provider, 'eth_chainId'))
  if (await current() === id) return
  const switchChain = () => request(provider, 'wallet_switchEthereumChain', [{chainId:mainnet.chainId}])
  try { await switchChain() }
  catch (error) {
    if (Number(error.code ?? error.data?.originalError?.code) !== 4902) throw error
    await request(provider, 'wallet_addEthereumChain', [mainnet])
    if (await current() !== id) await switchChain()
  }
  if (await current() !== id) fail('กรุณาเลือก KUB Mainnet ในกระเป๋า')
}

async function rpc(url, method, params = []) {
  const response = await fetch(url, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}), signal:AbortSignal.timeout(15000)
  })
  if (!response.ok) throw Object.assign(new Error('RPC '+response.status), {status:response.status})
  const body = await response.json()
  if (body.error) throw Object.assign(new Error(body.error.message), body.error)
  return body.result
}

export async function sendLegacyTx(provider, {from,to,data}, cfg = {}) {
  if (!address.test(from) || !address.test(to) || /^0x0{40}$/i.test(to) || !/^0x(?:[a-f0-9]{2})+$/i.test(data))
    fail('ข้อมูลธุรกรรมไม่ถูกต้อง')
  let gasPrice
  try { gasPrice = await request(provider,'eth_gasPrice') } catch {}
  const valid = () => /^0x[0-9a-f]+$/i.test(gasPrice) && BigInt(gasPrice)>0n
  if (!valid()) gasPrice = await rpc(cfg.fallbackRpcUrl || mainnet.rpcUrls[1],'eth_gasPrice')
  if (!valid()) fail('ตรวจสอบค่า Gas ไม่สำเร็จ')
  if (Number(await request(provider,'eth_chainId')) !== 96) fail('กรุณากลับไปที่ KUB Mainnet')
  const [active] = await request(provider,'eth_accounts')
  if (active?.toLowerCase() !== from.toLowerCase()) fail('บัญชีเปลี่ยนแล้ว กรุณาเชื่อมต่อใหม่')
  const txHash = await request(provider,'eth_sendTransaction',[{from,to,data,value:'0x0',gasPrice}])
  if (!hash.test(txHash)) fail('ยังไม่ได้รับรหัสธุรกรรม โปรดตรวจสอบกระเป๋าก่อนส่งซ้ำ')
  return txHash
}

const delay = ms => new Promise(resolve => setTimeout(resolve,ms))
export async function waitForReceipt(provider, txHash, cfg = {}) {
  const method = 'eth_getTransactionReceipt'
  let interval = 12000, fallback = false
  await delay(4000)
  for (let attempt=0; attempt<30; attempt++) {
    let receipt
    try {
      receipt = fallback ? await rpc(cfg.fallbackRpcUrl || mainnet.rpcUrls[1],method,[txHash])
        : await request(provider,method,[txHash])
      interval = 12000
    } catch (error) {
      if (/403|429/.test([error.status,error.code,error.message,error.data?.httpStatus].join(' ')))
        interval = Math.min(interval*2,96000)
      fallback = !fallback
    }
    if (receipt) {
      if (Number(receipt.status) !== 1) fail('ธุรกรรมไม่สำเร็จ ตรวจสอบใน KUBScan')
      return receipt
    }
    await delay(interval)
  }
  fail('ยังไม่ยืนยัน โปรดตรวจสอบใน KUBScan ก่อนส่งซ้ำ')
}

// Keccak-f[1600], little-endian lanes, Ethereum suffix 0x01.
const rotations = [0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14]
const rounds = [
  0x1n,0x8082n,0x800000000000808an,0x8000000080008000n,0x808bn,0x80000001n,
  0x8000000080008081n,0x8000000000008009n,0x8an,0x88n,0x80008009n,0x8000000an,
  0x8000808bn,0x800000000000008bn,0x8000000000008089n,0x8000000000008003n,
  0x8000000000008002n,0x8000000000000080n,0x800an,0x800000008000000an,
  0x8000000080008081n,0x8000000000008080n,0x80000001n,0x8000000080008008n
]
const rotate = (v,n) => BigInt.asUintN(64,(v << BigInt(n)) | (v >> BigInt(64-n)))
export function keccak256(text) {
  const bytes = [...new TextEncoder().encode(text),1]
  while (bytes.length%136) bytes.push(0)
  bytes[bytes.length-1] |= 128
  const a = Array(25).fill(0n), b = [], c = []
  for (let offset=0; offset<bytes.length; offset+=136) {
    for (let i=0;i<136;i++) a[i>>3] ^= BigInt(bytes[offset+i]) << BigInt(8*(i%8))
    for (const rc of rounds) {
      for (let x=0;x<5;x++) c[x]=a[x]^a[x+5]^a[x+10]^a[x+15]^a[x+20]
      for (let x=0;x<5;x++) for (let y=0;y<5;y++) {
        const i=x+5*y
        b[y+5*((2*x+3*y)%5)]=rotate(a[i]^c[(x+4)%5]^rotate(c[(x+1)%5],1),rotations[i])
      }
      for (let row=0;row<25;row+=5) for (let x=0;x<5;x++)
        a[row+x]=b[row+x]^(~b[row+(x+1)%5]&b[row+(x+2)%5])
      a[0]^=rc
    }
  }
  return '0x'+Array.from({length:32},(_,i)=>
    Number((a[i>>3] >> BigInt(8*(i%8))) & 255n).toString(16).padStart(2,'0')).join('')
}

const word = n => BigInt(n).toString(16).padStart(64,'0')
const selectors = new Map()
export function encodeCall(signature,...args) {
  const types = signature.slice(signature.indexOf('(')+1,-1).split(',').filter(Boolean)
  if (types.length!==args.length) fail('จำนวนพารามิเตอร์ไม่ถูกต้อง')
  if (!selectors.has(signature)) selectors.set(signature,keccak256(signature).slice(0,10))
  let tail = ''
  const head = types.map((type,i)=>{
    const v = args[i]
    if (type==='address' && address.test(v)) return word(v)
    if (type==='bytes32' && hash.test(v)) return v.slice(2)
    if (type==='bytes' && /^0x(?:[a-f0-9]{2})*$/i.test(v)) {
      const offset = word(32*types.length+tail.length/2)
      const hex = v.slice(2)
      tail += word(hex.length/2)+hex.padEnd(Math.ceil(hex.length/64)*64,'0')
      return offset
    }
    if (/^uint(8|16|32|64|256)$/.test(type) && /^(\d+|0x[a-f0-9]+)$/i.test(v)
      && BigInt(v)<(1n<<BigInt(type.slice(4)))) return word(v)
    fail('ข้อมูลสัญญาไม่ถูกต้อง · '+type)
  })
  return selectors.get(signature)+head.join('')+tail
}

export function decodeValue(type,data) {
  if (!/^0x(?:[a-f0-9]{64})+$/i.test(data)) fail('อ่านข้อมูลสัญญาไม่ได้')
  const first = data.slice(0,66)
  if (type==='bytes32') return first
  const n = BigInt(first)
  if (type==='address' && n<(1n<<160n)) return '0x'+first.slice(-40)
  if (/^uint(8|16|32|64|256)$/.test(type) && n<(1n<<BigInt(type.slice(4)))) return n
  if (type==='bytes' && n===32n && data.length>=130) {
    const size = Number(BigInt('0x'+data.slice(66,130)))*2
    if (130+size<=data.length) return '0x'+data.slice(130,130+size)
  }
  fail('ชนิดข้อมูลสัญญาไม่ถูกต้อง')
}

export function formatUsdt(units, decimals) {
  const digits = String(units).padStart(decimals+1,'0')
  return decimals ? (digits.slice(0,-decimals)+'.'+digits.slice(-decimals)).replace(/\.?0+$/,'') : digits
}

export async function getUsdtStatus(provider, player, cfg) {
  const contract = cfg.contractAddress
  if (Number(await request(provider,'eth_chainId'))!==96) fail('กรุณาเลือก KUB Mainnet')
  const read = async (to,type,signature,...args) => decodeValue(type,
    await request(provider,'eth_call',[{to,data:encodeCall(signature,...args)},'latest']))
  const token = await read(contract,'address','usdtToken()')
  if (token.toLowerCase()!==cfg.usdt?.address?.toLowerCase() || BigInt(token)===0n)
    fail('ที่อยู่ USDT ไม่ตรงกับการตั้งค่า')
  const decimals = Number(await read(token,'uint8','decimals()'))
  const price = await read(contract,'uint256','usdtBlessingPrice()')
  if (decimals!==6 || price!==10000n || price!==BigInt(cfg.usdt.blessingPriceUnits))
    fail('ราคาบนสัญญาไม่ตรงกับ 0.01 USDT')
  const balance = await read(token,'uint256','balanceOf(address)',player)
  const blessed = await read(contract,'uint8','hasGoldenBlessing(address)',player)===1n
  const allowance = blessed || balance<price ? null : await read(token,'uint256','allowance(address,address)',player,contract)
  return {token,decimals,price,balance,allowance,blessed}
}

async function transact(provider,from,cfg,to,data,onStep) {
  const txHash = await sendLegacyTx(provider,{from,to,data},cfg)
  onStep?.('รอยืนยันบน KUB Mainnet…',txHash)
  await waitForReceipt(provider,txHash,cfg)
  return txHash
}

export async function unlockGoldenBlessingWithUsdt(provider,player,cfg,runIdBytes32,onStep) {
  const contract = cfg.contractAddress
  const data = encodeCall('unlockGoldenBlessing(bytes32)',runIdBytes32)
  await ensureKubNetwork(provider,cfg)
  const {token,price,balance,allowance,decimals,blessed} = await getUsdtStatus(provider,player,cfg)
  if (blessed) fail('กระเป๋านี้ได้รับพานครูทองคำแล้ว')
  if (balance<price) fail('ต้องใช้ '+formatUsdt(price,decimals)+' USDT · เติมที่ kublerx.com')
  const approve = async amount => {
    onStep?.(amount===0n?'ล้างวงเงินเดิมเป็น 0 USDT':'อนุมัติ 0.01 USDT')
    await transact(provider,player,cfg,token,encodeCall('approve(address,uint256)',contract,amount),onStep)
  }
  if (allowance<price) {
    if (allowance>0n) await approve(0n)
    await approve(price)
  }
  onStep?.('บูชา 0.01 USDT')
  return transact(provider,player,cfg,contract,data,onStep)
}

export async function mintRelicDirect(provider,player,cfg,mint,onStep) {
  const {message,domain} = mint.attestation
  if (message.player?.toLowerCase()!==player.toLowerCase() || BigInt(message.deadline)<=BigInt(Math.floor(Date.now()/1000))
    || (domain && (Number(domain.chainId)!==96 || domain.verifyingContract?.toLowerCase()!==cfg.contractAddress.toLowerCase())))
    fail('ใบรับรองหมดอายุหรือไม่ตรงกับกระเป๋าและสัญญา')
  const data = encodeCall('mintRelicSelf(uint8,bytes32,uint64,bytes)',
    message.relicType,message.runId,message.deadline,mint.attestationSignature)
  await ensureKubNetwork(provider,cfg)
  return transact(provider,player,cfg,cfg.contractAddress,data,onStep)
}

export async function inscribeTrialDirect(provider,player,cfg,trial,onStep) {
  const data = encodeCall('inscribeTrialSelf(uint8,uint8,uint16,bytes32,uint32,bytes32)',
    trial.path,trial.bossId,trial.sealMask,trial.chantHash,trial.durationMs,trial.runId)
  await ensureKubNetwork(provider,cfg)
  return transact(provider,player,cfg,cfg.contractAddress,data,onStep)
}

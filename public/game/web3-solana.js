const memoProgramId = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr'

export function discoverSolanaWallets() {
  return {
    phantom: window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null),
    solflare: window.solflare
  }
}

export async function connectSolanaWallet(walletType) {
  const provider = discoverSolanaWallets()[walletType]
  const name = walletType==='phantom' ? 'Phantom' : 'Solflare'
  if (!provider?.connect) throw new Error('ไม่พบ '+name+' · กรุณาเปิดส่วนขยายกระเป๋า')
  const result = await provider.connect()
  const address = (provider.publicKey || result?.publicKey)?.toString()
  if (!address) throw new Error('เชื่อมต่อ '+name+' ไม่สำเร็จ')
  return {provider,name,address}
}

export function solscanLink(signature, cluster) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature)) throw new Error('รหัสธุรกรรม Solana ไม่ถูกต้อง')
  return 'https://solscan.io/tx/'+signature+(cluster==='mainnet-beta'?'':'?cluster=devnet')
}

export async function sendSolanaCrossChainSeal({
  provider, cluster='devnet', kubContract, kubSeed, pathId, scoreTaba, cfg, address
}) {
  if (!provider?.publicKey || !provider.signAndSendTransaction) throw new Error('เชื่อมต่อ Phantom หรือ Solflare ก่อน')
  if (!['mainnet-beta','devnet'].includes(cluster)) throw new Error('กรุณาเลือกเครือข่าย Solana')
  if (navigator.onLine===false) throw new Error('ออฟไลน์ · เชื่อมต่ออินเทอร์เน็ตเพื่อประทับตรา')
  const {Connection,Transaction,TransactionInstruction,PublicKey} =
    await import('https://esm.sh/@solana/web3.js@1.98.0').catch(()=>{
      throw new Error('โหลด Solana ไม่สำเร็จ · ตรวจสอบอินเทอร์เน็ต')
    })
  cfg ??= (await (await fetch('/api/saiyavet/config')).json()).solana
  const connection = new Connection(cluster==='mainnet-beta'?cfg.rpcUrl:cfg.devnetRpcUrl,'confirmed')
  const memo = `SAIYAVET|KUB96|${(kubContract||'sim').slice(0,12)}|${(kubSeed||'0x').slice(0,14)}|${pathId}|TABA:${scoreTaba}`
  const tx = new Transaction().add(new TransactionInstruction({
    programId:new PublicKey(memoProgramId), keys:[], data:new TextEncoder().encode(memo)
  }))
  tx.feePayer = new PublicKey(provider.publicKey.toString())
  if (address && address!==tx.feePayer.toString()) throw new Error('บัญชี Solana เปลี่ยนแล้ว กรุณาเชื่อมต่อใหม่')
  const block = await connection.getLatestBlockhash()
  tx.recentBlockhash = block.blockhash
  const fee = await connection.getFeeForMessage(tx.compileMessage())
  if (fee.value==null || await connection.getBalance(tx.feePayer)<fee.value)
    throw new Error('SOL ไม่พอสำหรับค่าธรรมเนียมบน '+cluster)
  const result = await provider.signAndSendTransaction(tx)
  const signature = result?.signature || result
  const explorerUrl = solscanLink(signature,cluster)
  // A failed RPC after broadcast must not prompt a second wallet submission.
  const confirmation = await connection.confirmTransaction({...block,signature},'confirmed').catch(()=>null)
  if (confirmation?.value.err) throw new Error('ธุรกรรม Solana ไม่สำเร็จ · ตรวจสอบใน Solscan')
  return {signature,cluster,explorerUrl}
}

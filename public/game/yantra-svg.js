// All motifs share a 48-unit grid.
const motifs = {
  lotus:'M14 44 5 34 3 19q1-4 4 0l4 8-2-14q0-5 4-2l3 13-1-16q2-4 4-1l2 17 1-20q2-4 4 0l1 20 2-17q2-3 4 1l-1 16 3-13q4-3 4 2l-2 14 4-8q3-4 4 0l-2 15-9 10M24 15v28',
  fang:'M17 45 7 35 3 16q1-4 4-1l6 11-1-19q2-4 4 0l3 16q3-5 5 1 2-6 5-1l3-16q2-4 4 0l-1 19 6-11q3-3 4 1l-4 19-10 10M19 23l-5 9 15 13m0-22 5 9-15 13',
  wing:'M10 44 4 32l-1-9q2-4 5 0L5 8q1-5 4-2l6 15 4-16q3-3 4 1l-3 19q5-4 5 2l-5 17M35 44l-7-9-1-13q2-4 5-1 2-5 5-2 3-3 5 1 4-1 4 4l-1 12-4 8M28 29l10-3q5 2 1 5l-6 2',
  white: 'M24 43C10 32 18 18 24 5c6 13 14 27 0 38ZM24 43C9 40 6 26 6 14l11 9M24 43C39 40 42 26 42 14L31 23M12 35 3 29q3 15 21 14 18 1 21-14l-9 6M24 23v12',
  dark: 'M23 44C-4 32 17 24 13 12l7 6Q27 12 24 3q13 8 9 23l7-7q4 18-17 25Zm0 0q-11-6 2-20-1 6 4 9t-6 11Z',
  hybrid: 'M24 3 44 24 24 45 4 24ZM24 3v9m0 24v9M9 24q15-24 30 0-15 24-30 0Zm10 0a5 5 0 1 0 10 0 5 5 0 1 0-10 0Z',
  naga: 'M17 43q22-2 13-11T19 20L8 19l5-7 9-2 6-7 1 8 9-4-5 9 9-1-9 9Q55 44 17 43ZM16 15h2M8 25q19 2 13 9t-14 0l5-4',
  garuda: 'M24 42 14 31 4 27l9-1-9-8 10 3L3 6l15 9 6 13 6-13 15-9-11 15 10-3-9 8 9 1-10 4ZM21 14l3-9 3 9-3 5Z',
  'suea-saming': 'M24 43 17 39 8 27l3-10-5-9q6-2 11 3l7-3 7 3q5-5 11-3l-5 9 3 10-9 12ZM24 9v13m-6-8 6 4 6-4M14 21l6 3m14-3-6 3m-7 6h6l-3 4Zm3 4-6 2m6-2 6 2M9 27l7 3m23-3-7 3',
  'ling-lom': 'M14 32C1 34 2 17 10 21Q13 10 20 10l8-6-1 7q10 2 11 10c8-4 9 13-4 11-3 13-17 13-20 0Zm10-9c-8-12-15 1-6 6m6-6c8-12 15 1 6 6m-11 4q5 5 10 0',
  erawan: 'M17 26C11 38 5 29 4 12l13 4 7-11 7 11 13-4c-1 17-7 26-13 14M17 16l5 20q1 7-6 3 9 9 11-3l4-20m-11 9-7 12m15-12 7 12M24 14v6',
  'meed-mor': 'M16 29 32 9l11-4-4 11-20 16M10 24l14 14M6 42l10-13 3 3Z',
  takrud: 'M5 33 33 5l10 10-28 28ZM11 27l10 10m6-26 10 10M14 24l10 10m0-20 10 10',
  'luk-sakod': 'M5 24a19 19 0 1 0 38 0 19 19 0 1 0-38 0Zm6 0 13-13 13 13-13 13Zm13-6v12m-6-6h12',
  'khiao-suea': 'M17 6h20Q43 34 9 43q14-17 8-37Zm0 7h20m-19 5h18',
  mic:'M17 12a7 7 0 0 1 14 0v11a7 7 0 0 1-14 0ZM10 22a14 14 0 0 0 28 0M24 36v7m-7 0h14',
  camera:'M4 12h26v25H4ZM30 21l13-8v23l-13-8',
  arrow:'M5 24h37M30 12l12 12-12 12', close:'M11 11l26 26M37 11 11 37',
  shrine:'M3 24q15-4 21-19 6 15 21 19L24 17ZM10 25v13h28V25M5 43h38M24 23l4 6-4 6-4-6Z',
  corner:'M2 46V2h44M6 34V6h28C15 7 9 17 12 23s10-4 4-5Q20 8 32 12q-8 1-9 10T6 34Z',
  check:'m9 24 10 10L39 14',
  wallet:'M41 17H6v23h35V17ZM6 17l30-9v9m5 7H29v9h12',
  compass:'M24 1l6 17 17 6-17 6-6 17-6-17-17-6 17-6ZM8 8l32 32m0-32L8 40m2-16a14 14 0 1 0 28 0 14 14 0 1 0-28 0Z',
  soundOn:'M8 19h8l10-9v28l-10-9H8ZM32 16q6 8 0 16M37 11q9 13 0 26',
  soundOff:'M8 19h8l10-9v28l-10-9H8ZM31 18l11 12M42 18 31 30'
}
export function icon(id) {
  return `<svg aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="${motifs[id] || motifs.compass}"/></svg>`
}

export function yantra(seed, stage = 8, color = '#F5C451') {
  let hash = 2166136261
  for (const c of String(seed)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0
  const repeat = (count, draw) => Array.from({length:count}, (_,i) =>
    `<g transform="rotate(${360*i/count})">${draw(i)}</g>`).join('')
  const circle = r => `<circle r="${r}"/>`
  const n = 8 + (hash % 3) * 4
  const layers = [
    circle(32) + circle(37) + repeat(4, () => '<path d="M0 0-14-14 0-31 14-14Z"/>'),
    repeat(n, () => '<path d="M0-38Q-23-55 0-84Q23-55 0-38ZM0-50V-74"/>'),
    circle(85) + circle(90) + repeat(4, () => '<path d="M-65-65H65V65"/>'),
    repeat(8, () => '<path d="M0-158 61-61 0-90-61-61ZM0-145 17-104 0-95-17-104Z"/>'),
    circle(160) + circle(165) + repeat(16, () => '<circle cy="-133" r="6"/><path d="M0-140v-15"/>'),
    repeat(32, i => `<path d="M0-170v-20m-5 6 5-6 5 6M-5-174q10 ${(hash>>>i)&1 ? -14 : 14} 10 0"/>`),
    circle(195) + circle(200) + repeat(128, i => `<path d="M0-200v${i%4 ? -4 : -10}"/>`),
    repeat(8, () => '<path d="M-54-193Q-6-197 0-247Q6-197 54-193M0-202l-6-11 6-17 6 17ZM-17-204Q-28-225-53-214Q-32-213-28-205M17-204Q28-225 53-214Q32-213 28-205"/>')
  ]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-250 -250 500 500" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round"><g transform="rotate(${hash % 45})">${layers.slice(0, Math.max(1,stage)).join('')}</g></svg>`
}

// QR version 6-L, byte mode, mask 0. Two Reed–Solomon blocks of 68 + 18.
export function linkQR(url) {
  const bytes = new TextEncoder().encode(url)
  if (bytes.length > 134) return ''
  const bits = (value, width) => value.toString(2).padStart(width, '0')
  const stream = '0100' + bits(bytes.length,8) + Array.from(bytes,b=>bits(b,8)).join('') + '0000'
  const data = stream.match(/.{8}/g).map(b=>parseInt(b,2))
  for(let i=0;data.length<136;i++) data.push(i%2 ? 17 : 236)
  function multiply(a,b) {
    let v=0
    while(b) {
      if(b&1) v ^= a
      b >>= 1
      a = (a<<1) ^ (a&128 ? 285 : 0)
    }
    return v
  }
  let poly=[1], root=1
  for(let i=0;i<18;i++) {
    poly = [...poly,0].map((x,k)=>x ^ multiply(poly[k-1] || 0,root))
    root=multiply(root,2)
  }
  function encode(block) {
    const code = block.concat(Array(18).fill(0))
    for(let i=0;i<68;i++) {
      const factor=code[i]
      poly.forEach((v,k)=>code[i+k]^=multiply(v,factor))
    }
    return block.concat(code.slice(68))
  }
  const a=encode(data.slice(0,68)), b=encode(data.slice(68))
  const payload=a.map((v,i)=>bits(v,8)+bits(b[i],8)).join('')
  const grid=Array.from({length:41},()=>Array(41).fill(null))
  for(let i=0;i<41;i++) grid[6][i]=grid[i][6]=!(i%2)
  for(const [cx,cy,r] of [[3,3,4],[37,3,4],[3,37,4],[34,34,2]]) {
    for(let x=-r;x<=r;x++) for(let y=-r;y<=r;y++) {
      const d=Math.max(Math.abs(x),Math.abs(y))
      if(grid[cy+y] && cx+x>=0 && cx+x<41) grid[cy+y][cx+x]=r===2 ? d!==1 : d!==2 && d!==4
    }
  }
  for(let i=0;i<15;i++) {
    const v=(0x77c4>>i)&1
    if(i<8) grid[i<6?i:i+1][8]=v
    else grid[8][i===8?7:14-i]=v
    if(i<8) grid[8][40-i]=v
    else grid[26+i][8]=v
  }
  grid[33][8]=1
  let pos=0, up=true
  for(let col=40;col>0;col-=2) {
    if(col===6) col--
    for(let row=0;row<41;row++) for(const x of [col,col-1]) {
      const y=up?40-row:row
      if(grid[y][x]===null) grid[y][x]=(Number(payload[pos++]||0) ^ ((x+y)%2===0))
    }
    up=!up
  }
  const path=grid.map((row,y)=>row.map((on,x)=>on?`M${x} ${y}h1v1h-1Z`:'').join('')).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 49 49" shape-rendering="crispEdges" role="img" aria-label="QR KUBScan"><rect x="-4" y="-4" width="49" height="49" fill="white"/><path d="${path}"/></svg>`
}

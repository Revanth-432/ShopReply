import copper from './motion/copper.webp'
import espresso from './motion/espresso.webp'
import ivory from './motion/ivory.webp'

const finishes = { copper, espresso, ivory }

export function Sculpture({ finish='copper', className='' }) {
  return <img className={'sculpture '+className} src={finishes[finish]} alt="" width="910" height="910" decoding="async"/>
}

export function Logo() {
  return <svg viewBox="0 0 42 40" aria-hidden="true" width="34" height="34">
    <path d="M6 24C-6 13 4 1 17 1c10 0 16 5 16 12H22C13 13 7 17 6 24Zm6 11 2-5c-6-6 0-15 12-15 18 0 21 20 2 20-3 0-6-.2-8-1l-10 5Z" fill="currentColor" />
  </svg>
}

export function Wordmark({ staticMark = false }) {
  const Tag = staticMark ? 'span' : 'a'
  return <Tag href={staticMark ? undefined : '/#home'} className="sr-wordmark" aria-label={staticMark ? undefined : 'ShopReply home'}>
    <Logo/>ShopReply
  </Tag>
}

export function Arrow() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h19m-7-7 7 7-7 7" stroke="currentColor" strokeWidth="1.6" fill="none"/></svg>
}


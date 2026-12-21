// One drawing and one scale for the symbol and lettering, even at fractional zoom.
export function Brand({ dark }: { dark: boolean }) {
  const tone = dark ? 'dark' : 'light'
  const candidates = (variant: string) =>
    [1, 2, 3].map((d) => '/brand/' + variant + '-' + tone + '-' + d + 'x.png ' + d + 'x').join(', ')
  return (
    <>
      <picture key={tone} className="ocera-sampled" aria-hidden="true">
        <source media="(max-width:760px)" srcSet={candidates('symbol')} />
        <img
          alt=""
          draggable={false}
          src={'/brand/header-' + tone + '-1x.png'}
          srcSet={candidates('header')}
          onLoad={(e) => e.currentTarget.parentElement?.classList.add('ready')}
          onError={(e) => e.currentTarget.parentElement?.classList.remove('ready')}
        />
      </picture>
      <svg
        className="ocera-lockup"
        aria-hidden="true"
        viewBox="0 0 2240 640"
        preserveAspectRatio="xMinYMid slice"
        focusable="false"
      >
        <g className="ocera-emblem">
          <path d="M55 417C42 383 35 353 35 320C35 162 163 34 320 34C478 34 605 162 605 320Q605 342 602 363C570 354 540 351 507 355Q514 329 514 304C514 197 427 110 320 110C213 110 126 197 126 304Q126 342 140 376C110 385 81 399 55 417Z" />
          <path d="M397 172C405 223 414 232 465 240C414 248 405 257 397 308C389 257 380 248 329 240C380 232 389 223 397 172Z" />
          <path d="M64 438C151 377 248 365 351 408C264 446 183 476 84 481Q73 462 64 438Z" />
          <path d="M128 532C318 517 400 376 528 376C566 376 598 383 632 396C420 357 416 505 232 545C386 554 432 411 590 413C551 526 444 606 320 606C246 606 179 578 128 532Z" />
        </g>
        <g className="ocera-letters" transform="translate(729 117) scale(2.76)">
          <path
            fillRule="evenodd"
            transform="translate(0 0)"
            d="M73-3C116-3 146 28 146 70C146 114 115 147 72 147C29 147 0 116 0 74C0 31 31-3 73-3ZM70 6C42 6 28 32 28 69C28 110 45 138 76 138C103 138 118 112 118 75C118 34 101 6 70 6Z"
          />
          <path
            fillRule="evenodd"
            transform="translate(158 0)"
            d="M88 119C81 135 66 147 46 147C19 147 0 127 0 97C0 65 22 41 53 41C73 41 86 51 86 63C86 70 81 75 74 75C66 75 63 70 62 63C61 54 57 49 49 49C33 49 23 65 23 88C23 115 36 132 56 132C69 132 76 125 83 115Z"
          />
          <path
            fillRule="evenodd"
            transform="translate(255 0)"
            d="M90 118C83 135 68 147 47 147C19 147 0 127 0 96C0 65 21 41 49 41C76 41 91 59 90 87L23 87C23 115 36 132 57 132C70 132 78 125 85 114ZM23 79L65 78C65 60 59 49 47 49C34 49 26 61 23 79Z"
          />
          <path
            fillRule="evenodd"
            transform="translate(355 0)"
            d="M0 144V138C12 137 15 135 15 125V71C15 61 13 59 0 58V52L34 41H37V67C44 51 54 41 66 41C75 41 81 47 81 55C81 63 76 68 69 68C60 68 59 61 52 61C47 61 42 67 38 77V124C38 135 41 137 57 138V144Z"
          />
          <path
            fillRule="evenodd"
            transform="translate(443 0)"
            d="M58 131C49 141 39 147 25 147C10 147 0 137 0 123C0 106 13 97 37 89L57 82V72C57 56 51 49 40 49C30 49 25 54 25 62C25 71 21 76 14 76C7 76 3 72 3 65C3 52 21 41 44 41C68 41 80 51 80 73V123C80 131 82 134 87 134C90 134 93 132 96 130L99 135C93 143 85 147 76 147C65 147 60 141 58 131ZM57 91L44 96C29 102 23 108 23 118C23 128 29 133 38 133C45 133 51 129 57 123Z"
          />
        </g>
      </svg>
    </>
  )
}

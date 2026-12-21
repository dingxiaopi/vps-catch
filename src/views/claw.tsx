/** 首页的像素抓娃娃机。直接写在页面里，颜色才能跟着深色模式变 */
export const Claw = ({ empty }: { empty?: boolean }) => (
  <svg class="claw" aria-hidden="true" width="320" height="128" viewBox="0 0 320 128">
    <defs>
      <pattern id="dust" width="5" height="5" patternUnits="userSpaceOnUse"><rect class="dust" width="1.6" height="1.6" /></pattern>
    </defs>
    <path fill="url(#dust)" d="M3 126V96h18V74h19V65h13V54h26v21h18v11h18v40zm195 0V82h23V56h12V44h23v26h17v19h24v12h16v25z" />
    <path class="rope" fill="none" stroke-width="3" d="M149 5v17m8 0V5m-15 0h23" />
    <circle class="sun" cx="159" cy="73" r="53" />
    <g class="ink" fill="none" stroke-width="2" stroke-linejoin="round">
      <path d="M16 44h53M24 39h9v-7h10v-6h11v6h8v7h13m150-9h14v-5h9v-6h12v6h8v5h12m-39 5h39M2 126h316" />
      <path class="paper" d="M52 113H38v-12h14v-9h31v11h13v23H52zm178 13v-16h14v-9h24v9h15v16" />
      <path d="M86 43h12m-6-6v12m121 18h12m-6-6v12M47 105h-5m27-7H57m12 5H57m12 6H57m180 7h11m6-9h10m-10 6h10m-10 6h10" />
    </g>
    <g class="on-sun" fill="none" stroke-width="3" stroke-linejoin="round">
      <path d="M149 20v11h8V20" />
      <path d="M142 33h22v10h-22z" />
      <path class="solid" stroke-width="2" d="m113 71-7-6 28-28h8v6h-5l-23 23 5 5zm77 0 5-5-24-23h-7v-6h9l28 28-8 9z" />
      {!empty && <g transform="rotate(-9 153 80)">
        <path class="case" d="M121 59h67v38h-67z" />
        <path class="solid" d="M121 76h67v4h-67zM129 65h5v5h-5zm0 21h5v5h-5z" />
        <path d="M142 68h19m-19 20h19m8-23v6m5-6v6m5-6v6m-10 14v6m5-6v6m5-6v6" />
      </g>}
      <path stroke-width="2" d="M132 118h44" />
    </g>
  </svg>
);

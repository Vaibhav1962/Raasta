// The intro's scene, copied unchanged from praapya-landing-intro.html: the runway, the plane and the boom barrier as inline
// SVG, animated only by the CSS in ui/intro.css. It holds no text. It is set as markup, not rebuilt as JSX, so it stays
// exactly the file's own and nothing can drift from it.
export const INTRO_SCENE = `<svg class="iscene" viewBox="0 0 1200 380" aria-hidden="true">
<g class="spd" stroke="#F6F2EA" stroke-linecap="round" stroke-width="2"><path d="M80 214h120M40 240h150M110 268h110M60 290h90" opacity=".5"/></g>
<rect x="0" y="306" width="1200" height="22" fill="#2B2924"/><path d="M0 307h1200" stroke="#4A463F" stroke-width="2"/>
<path class="dsh" d="M0 318H1200" stroke="#F6F2EA" stroke-width="3" stroke-dasharray="34 30" fill="none"/>
<g fill="#F0A033"><circle cx="60" cy="342" r="3"/><circle cx="260" cy="342" r="3"/><circle cx="460" cy="342" r="3"/><circle cx="660" cy="342" r="3"/><circle cx="860" cy="342" r="3"/><circle cx="1060" cy="342" r="3"/></g>
<g class="bar"><rect x="1100" y="262" width="12" height="46" rx="2" fill="#4A463F"/><g class="arm" style="transform-origin:1106px 272px"><rect x="960" y="266" width="146" height="12" rx="2" fill="url(#hz)"/></g><circle class="lamp" cx="1106" cy="256" r="6" fill="#E2765C"/></g>
<defs><pattern id="hz" width="32" height="12" patternUnits="userSpaceOnUse" patternTransform="skewX(-30)"><rect width="16" height="12" fill="#F0A033"/><rect x="16" width="16" height="12" fill="#1C1B18"/></pattern></defs>
<g transform="translate(0 242)"><g class="pl">
<ellipse class="psh" cx="112" cy="64" rx="98" ry="3.5" fill="#000" opacity=".45"/>
<g class="dust" fill="#8E877A"><circle cx="150" cy="59" r="4"/><circle cx="132" cy="58" r="3"/><circle cx="116" cy="59" r="2.4"/></g>
<g class="pi" style="transform-origin:144px 58px">
<path d="M122 39L152 30L160 32L136 43Z" fill="#A79F8E"/>
<path d="M30 32L6 24L16 21L44 29Z" fill="#BFB8A8"/>
<path d="M10 41C10 30 40 23 112 23L170 25C198 27 214 35 216 41C214 47 198 52 170 52H40C22 52 10 49 10 41Z" fill="#F6F2EA"/>
<path d="M10 44C12 50 24 52 42 52H170C198 52 212 47 216 41C204 46 160 48 100 48H28C18 48 12 47 10 44Z" fill="#D9D2C3"/>
<path d="M24 41H196" stroke="#F0A033" stroke-width="3.2" stroke-linecap="round"/>
<path d="M186 30c9 1 17 5 22 10h-24z" fill="#2B2924"/><path d="M190 32c6 1 11 3 14 6" stroke="#6B655A" stroke-width="1.2" fill="none"/>
<path d="M18 37L0 4H26L60 30Z" fill="#F0A033"/><path d="M0 4H26L29 8H3Z" fill="#9A5B0B"/><circle class="stb" cx="2" cy="5.5" r="2" fill="#fff"/>
<path d="M20 38L-2 34L8 30L42 34Z" fill="#D9D2C3"/>
<g fill="#2B2924"><circle cx="66" cy="34" r="2.6"/><circle cx="80" cy="34" r="2.6"/><circle cx="94" cy="34" r="2.6"/><circle cx="108" cy="34" r="2.6"/><circle cx="122" cy="34" r="2.6"/><circle cx="136" cy="34" r="2.6"/><circle cx="150" cy="34" r="2.6"/><circle cx="164" cy="34" r="2.6"/></g>
<rect x="50" y="29" width="7" height="14" rx="3" fill="none" stroke="#BFB8A8" stroke-width="1.2"/><rect x="172" y="29" width="7" height="14" rx="3" fill="none" stroke="#BFB8A8" stroke-width="1.2"/>
<path d="M94 41L62 70H94L148 41Z" fill="#D9D2C3"/><path d="M62 70L57 59L65 62Z" fill="#F0A033"/><path d="M148 41L94 70" stroke="#F6F2EA" stroke-width="1.2" opacity=".7"/>
<rect x="98" y="51" width="34" height="12" rx="6" fill="#8E877A"/><ellipse cx="128" cy="57" rx="2.8" ry="5.6" fill="#2B2924"/><circle cx="128" cy="57" r="1.4" fill="#F6F2EA"/>
<path d="M144 52V58M190 51V58" stroke="#6B655A" stroke-width="3"/>
<circle cx="144" cy="58" r="5.5" fill="#1C1B18"/><circle cx="144" cy="58" r="2" fill="#8E877A"/><circle cx="190" cy="58" r="4.5" fill="#1C1B18"/><circle cx="190" cy="58" r="1.6" fill="#8E877A"/>
<circle class="bcn" cx="108" cy="51" r="1.8" fill="#E2765C"/>
</g></g></g>
</svg>`;

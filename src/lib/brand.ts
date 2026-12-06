// Brand geometry shared by the server (logos) and the browser (the loading screen).
// The White Matrix logo is traced from the company artwork: 131 rounded tiles ("white" in teal, "matrix" in indigo)
// inside two brackets, on a 723 × 411 grid. The Synq mark is a Q drawn as two sync arcs with a White Matrix tile for a tail.

export const WM = { w: 723, h: 411, cx: 361.5, cy: 205.5 };

/** x, y, row (0 = "white" 25-unit tiles, 1 = "matrix" 21-unit tiles), rounded corners (1 tl, 2 tr, 4 br, 8 bl) — repeated. */
const RAW = [68,65,0,0,127,65,0,0,186,65,0,0,231,65,0,0,365,65,0,0,410,65,0,0,543,65,0,1,573,65,0,0,602,65,0,0,632,65,0,2,68,94,0,0,127,94,0,0,186,94,0,0,231,94,0,0,261,94,0,0,290,94,0,0,320,94,0,2,365,94,0,2,410,94,0,0,439,94,0,0,469,94,0,0,498,94,0,0,543,94,0,0,632,94,0,0,68,124,0,0,127,124,0,0,186,124,0,0,231,124,0,0,320,124,0,0,365,124,0,0,410,124,0,0,543,124,0,0,573,124,0,0,602,124,0,0,632,124,0,4,68,153,0,0,127,153,0,0,186,153,0,0,231,153,0,0,320,153,0,0,365,153,0,0,410,153,0,0,498,153,0,0,543,153,0,0,68,183,0,8,98,183,0,0,127,183,0,4,157,183,0,8,186,183,0,4,231,183,0,0,320,183,0,0,365,183,0,0,410,183,0,8,439,183,0,0,469,183,0,0,498,183,0,4,543,183,0,8,573,183,0,0,602,183,0,0,632,183,0,0,68,228,1,0,92,228,1,0,117,228,1,2,141,228,1,1,166,228,1,2,203,228,1,0,227,228,1,0,252,228,1,0,276,228,1,2,313,228,1,0,424,228,1,0,448,228,1,0,472,228,1,0,497,228,1,2,534,228,1,0,571,228,1,0,644,228,1,0,68,252,1,0,117,252,1,0,166,252,1,0,276,252,1,0,313,252,1,0,338,252,1,0,362,252,1,0,386,252,1,0,424,252,1,0,497,252,1,0,534,252,1,2,571,252,1,0,644,252,1,0,68,277,1,0,117,277,1,0,166,277,1,0,203,277,1,1,227,277,1,0,252,277,1,0,276,277,1,0,313,277,1,0,424,277,1,0,497,277,1,0,534,277,1,0,571,277,1,8,644,277,1,4,68,301,1,0,117,301,1,0,166,301,1,0,203,301,1,0,276,301,1,0,313,301,1,0,386,301,1,0,424,301,1,0,534,301,1,0,571,301,1,1,596,301,1,0,620,301,1,0,644,301,1,2,68,326,1,0,117,326,1,0,166,326,1,0,203,326,1,8,227,326,1,0,252,326,1,0,276,326,1,4,313,326,1,8,338,326,1,0,362,326,1,0,386,326,1,4,424,326,1,0,534,326,1,0,571,326,1,0,644,326,1,0];

export type WmTile = { x: number; y: number; s: number; row: 0 | 1; round: number };
export const WM_TILES: WmTile[] = Array.from({ length: RAW.length / 4 }, (_, i) => {
  const [x, y, row, round] = RAW.slice(i * 4, i * 4 + 4);
  return { x, y, s: row ? 21 : 25, row: row as 0 | 1, round };
});

/** A tile as a path: corners named in `round` become near-quarter circles, the rest keep a small radius.
 *  Big (88%) + small (12%) = the side, so neighbouring corners never overlap; the CSS tiles use the same split. */
export function tilePath({ x, y, s, round }: WmTile) {
  const r = (bit: number) => (round & bit ? s * 0.88 : s * 0.12);
  const [tl, tr, br, bl] = [r(1), r(2), r(4), r(8)].map((v) => +v.toFixed(2));
  return `M${x + tl} ${y}H${x + s - tr}A${tr} ${tr} 0 0 1 ${x + s} ${y + tr}V${y + s - br}A${br} ${br} 0 0 1 ${x + s - br} ${y + s}H${x + bl}A${bl} ${bl} 0 0 1 ${x} ${y + s - bl}V${y + tl}A${tl} ${tl} 0 0 1 ${x + tl} ${y}Z`;
}

/** Brackets: a 21-unit stroke, 119-unit arms, the full logo height. */
export const WM_BRACKETS = 'M0 0H119V21H21V390H119V411H0ZM723 0H604V21H702V390H604V411H723Z';

/** The Synq mark on a 48-unit grid: two arcs (stroked, round caps) and the tile (filled). */
export const SYNQ = {
  arcA: 'M17.41 10.91A12 12 0 0 1 33.09 26.59',
  arcB: 'M26.59 33.09A12 12 0 0 1 10.91 17.41',
  tile: 'M33.5 31.2H39.7A2.3 2.3 0 0 1 42 33.5V35.8A6.2 6.2 0 0 1 35.8 42H33.5A2.3 2.3 0 0 1 31.2 39.7V33.5A2.3 2.3 0 0 1 33.5 31.2Z', // 10.8 units, about 2 clear of both arc caps
  stroke: 5.4,
  viewBox: '-1.5 -1.5 48 48', // the loading screen's frame: room for the arcs to spin in
  iconBox: '3.5 3.5 40 40',   // the logo's frame: ring and tail centred together, so the mark sits in the middle of its square
};

// Self-check: the traced logo keeps every tile on the grid ("white" 60 tiles, "matrix" 71).
if (process.env.NODE_ENV !== 'production') {
  const white = WM_TILES.filter((t) => t.row === 0).length;
  console.assert(WM_TILES.length === 131 && white === 60, 'White Matrix tiles: expected 131 (60 + 71)');
  console.assert(WM_TILES.every((t) => t.x >= 0 && t.x + t.s <= WM.w && t.y >= 0 && t.y + t.s <= WM.h), 'White Matrix tiles: out of bounds');
}

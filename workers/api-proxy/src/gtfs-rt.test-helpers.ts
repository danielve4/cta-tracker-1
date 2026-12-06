// A tiny GTFS Realtime encoder for tests: just enough protobuf to build sample feeds by hand.

const encoder = new TextEncoder();

function varint(n: number | bigint): number[] {
  let v = BigInt.asUintN(64, BigInt(n));
  const out: number[] = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v) {
      b |= 0x80;
    }
    out.push(b);
  } while (v);
  return out;
}

const tag = (field: number, wire: number) => varint(field * 8 + wire);
export const int = (field: number, n: number | bigint) => [...tag(field, 0), ...varint(n)];
export const str = (field: number, s: string) => {
  const bytes = [...encoder.encode(s)];
  return [...tag(field, 2), ...varint(bytes.length), ...bytes];
};
export const msg = (field: number, body: number[]) => [...tag(field, 2), ...varint(body.length), ...body];
export const float = (field: number, x: number) => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setFloat32(0, x, true);
  return [...tag(field, 5), ...bytes];
};
export const feed = (...entities: number[][]) =>
  new Uint8Array([...msg(1, [...str(1, '2.0'), ...int(3, 1765000000)]), ...entities.flat()]);

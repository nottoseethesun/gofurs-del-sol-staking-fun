/**
 * Tests of the app's icon: the color wheel at the top left of every
 * page, as the files a browser shows in a tab or on a home screen, and
 * a desktop beside the app's name.
 *
 * The header draws the wheel in CSS (`.gofurs-brand-mark` of
 * `app/staking/ui/styles.css`). An icon cannot read the stylesheet, so
 * four files hold the wheel once more: `favicon.svg`, in slices;
 * `favicon.ico`, at four sizes, which Windows shows on its desktop too;
 * `desktop.png`, for a Linux desktop; and `apple-touch-icon.png`, on
 * the page's dark purple, since a home screen shows no transparent
 * part. These tests read the wheel from the stylesheet and compare each
 * file with it. So a change of the wheel or of its colors that leaves
 * the icon behind fails here.
 *
 * No browser is used: the SVG is read as text, and the others as
 * pixels.
 *
 * @module
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { inflateSync } from "node:zlib";
import { pngSize } from "../lib/token-logo/png.ts";
import { bytesAt } from "./helpers/base-disk.ts";
import { readMarkup } from "./helpers/page-markup.ts";
import { colorCodes, readStyles } from "./helpers/page-styles.ts";
import { repositoryText } from "./helpers/scripts-repository.ts";

/** The folder the pages and their icon are in. */
const UI = "app/staking/ui";

/** The wheel, as the stylesheet writes it on one line. */
const WHEEL = /^conic-gradient\( ?from (\d+)deg, (.+?) ?\)$/;

/** A slice of the icon: its color, and where its first edge ends. */
const SLICE = /<path fill="(#[0-9a-f]{6})" d="M32 32 (-?[\d.]+) (-?[\d.]+) /g;

/** The slices the icon draws the wheel in. */
const SLICES = 120;

/** How far a color may be from the wheel's, in levels of 255. */
const NEAR = 5;

/** A color's red, green and blue, each from 0 to 255. */
type Rgb = readonly [number, number, number];

/** The wheel: where it starts, in degrees, and its colors in turn. */
interface Wheel {
  readonly from: number;
  readonly colors: ReadonlyArray<Rgb>;
}

/** A picture: its size, and its pixels as red, green, blue, alpha. */
interface Picture {
  readonly size: number;
  readonly at: (x: number, y: number) => ReadonlyArray<number>;
}

/**
 * Reads a file of the icon.
 *
 * @param name - The file's name.
 * @returns Its bytes.
 */
async function iconBytes(name: string): Promise<Buffer> {
  return bytesAt(new URL(`../${UI}/${name}`, import.meta.url));
}

/**
 * Reads a color of the stylesheet's palette.
 *
 * @param name - The custom property that holds it.
 * @returns The color.
 */
function paletteColor(name: string): Rgb {
  const { declarations } = readStyles(repositoryText(`${UI}/styles.css`));
  const value = declarations.find(({ property }) => property === name)?.value;
  const [code] = colorCodes(value ?? "");
  assert.ok(code !== undefined, `the stylesheet gives ${name} no color`);
  return rgbOf(code);
}

/**
 * Reads a color code.
 *
 * @param code - The code, such as `#38dcce`.
 * @returns The color.
 */
function rgbOf(code: string): Rgb {
  const channel = (at: number): number =>
    Number.parseInt(code.slice(at, at + 2), 16);
  return [channel(1), channel(3), channel(5)];
}

/**
 * Reads the wheel from the stylesheet.
 *
 * @returns The one gradient there that runs around a point.
 */
function headerWheel(): Wheel {
  const { declarations } = readStyles(repositoryText(`${UI}/styles.css`));
  const wheels = declarations.flatMap(({ value }) => {
    const match = WHEEL.exec(value);
    return match === null ? [] : [match];
  });
  assert.equal(wheels.length, 1, "the stylesheet draws one wheel");
  const [, from = "", stops = ""] = wheels[0] ?? [];
  return {
    from: Number(from),
    colors: [...stops.matchAll(/var\((--[\w-]+)\)/g)].map(([, name = ""]) =>
      paletteColor(name),
    ),
  };
}

/**
 * Finds the wheel's color in a direction, as CSS mixes it.
 *
 * @param wheel - The wheel.
 * @param degrees - The direction, clockwise from straight up.
 * @returns The color.
 */
function colorTowards(wheel: Wheel, degrees: number): Rgb {
  const turned = (degrees - wheel.from + 720) % 360;
  const place = (turned / 360) * (wheel.colors.length - 1);
  const before = Math.min(Math.floor(place), wheel.colors.length - 2);
  const mix = (channel: 0 | 1 | 2): number => {
    const one = wheel.colors[before]?.[channel] ?? Number.NaN;
    const next = wheel.colors[before + 1]?.[channel] ?? Number.NaN;
    return one + (next - one) * (place - before);
  };
  return [mix(0), mix(1), mix(2)];
}

/**
 * Finds the direction of a point from another.
 *
 * @param right - How far it is to the right.
 * @param down - How far it is down.
 * @returns The direction, clockwise from straight up, in degrees.
 */
function direction(right: number, down: number): number {
  return ((Math.atan2(right, -down) * 180) / Math.PI + 360) % 360;
}

/**
 * Tells how far two colors are apart.
 *
 * @param one - A color.
 * @param other - Another; an alpha after its blue is passed over.
 * @returns The largest difference of a channel; `NaN` when one lacks a
 *   channel.
 */
function apart(one: Rgb, other: ReadonlyArray<number>): number {
  return Math.max(
    ...one.map((value, channel) =>
      Math.abs(value - (other[channel] ?? Number.NaN)),
    ),
  );
}

/**
 * Compares a picture of the wheel with the stylesheet's, pixel by
 * pixel. The disc's soft edge is left out, and so is its very middle,
 * where every color meets.
 *
 * @param picture - The picture, with the wheel in its middle.
 * @param radius - The disc's radius, in pixels.
 * @returns The largest difference of a channel, over every pixel.
 */
function furthest(picture: Picture, radius: number): number {
  const wheel = headerWheel();
  const middle = (picture.size - 1) / 2;
  let most = 0;
  let compared = 0;
  for (let y = 0; y < picture.size; y += 1) {
    for (let x = 0; x < picture.size; x += 1) {
      const far = Math.hypot(x - middle, y - middle);
      if (far > 2 && far < radius - 1.5) {
        const wanted = colorTowards(wheel, direction(x - middle, y - middle));
        most = Math.max(most, apart(wanted, picture.at(x, y)));
        compared += 1;
      }
    }
  }
  assert.ok(compared > 0, "no pixel was compared");
  return most;
}

/**
 * Reads one of an ICO file's pictures that is a bitmap of 32 bits a
 * pixel: blue, green, red and alpha, the bottom row first.
 *
 * @param bitmap - The picture's bytes.
 * @param size - The size the file gives it.
 * @returns The picture.
 */
function bitmapPicture(bitmap: Buffer, size: number): Picture {
  const header = bitmap.readUInt32LE(0);
  assert.equal(bitmap.readUInt32LE(4), size, "its width");
  assert.equal(bitmap.readUInt16LE(14), 32, "its bits a pixel");
  return {
    size,
    at: (x, y) => {
      const pixel = header + ((size - 1 - y) * size + x) * 4;
      const [blue = 0, green = 0, red = 0, alpha = 0] = bitmap.subarray(
        pixel,
        pixel + 4,
      );
      return [red, green, blue, alpha];
    },
  };
}

/**
 * Reads the pictures an ICO file holds: each a bitmap, or a whole PNG,
 * which is how a picture of 256 pixels is kept in one.
 *
 * @param file - The file's bytes.
 * @returns The pictures, in the file's order.
 */
function icoPictures(file: Buffer): Array<Picture> {
  assert.equal(file.readUInt32LE(0), 0x00010000, "the file is an icon");
  return Array.from({ length: file.readUInt16LE(4) }, (_, index) => {
    const entry = 6 + index * 16;
    /*- The size has one byte, in which 256 is written as 0. */
    const size = file.readUInt8(entry) || 256;
    const from = file.readUInt32LE(entry + 12);
    const picture = file.subarray(from, from + file.readUInt32LE(entry + 8));
    return pngSize(picture) === null
      ? bitmapPicture(picture, size)
      : pngPicture(picture);
  });
}

/**
 * Undoes the filter of each row of a PNG's pixels.
 *
 * @param packed - The rows: each a filter's number, then its bytes.
 * @param row - How many bytes a row has, without its filter's number.
 * @param height - How many rows there are.
 * @param each - How many bytes a pixel has.
 * @returns The pixels' bytes, row after row.
 */
function unfiltered(
  packed: Buffer,
  row: number,
  height: number,
  each: number,
): Buffer {
  /*- A row of zeros above the first, and a pixel of zeros before each
      row's first: what the filters take the picture's outside to be. */
  const wide = row + each;
  const pixels = Buffer.alloc(wide * (height + 1));
  for (let y = 0; y < height; y += 1) {
    const filter = packed.readUInt8(y * (row + 1));
    for (let x = 0; x < row; x += 1) {
      const at = (y + 1) * wide + x + each;
      const left = pixels.readUInt8(at - each);
      const up = pixels.readUInt8(at - wide);
      const corner = pixels.readUInt8(at - wide - each);
      const guess = left + up - corner;
      const nearest = [left, up, corner].reduce((best, next) =>
        Math.abs(guess - next) < Math.abs(guess - best) ? next : best,
      );
      const added = [0, left, up, (left + up) >> 1, nearest][filter] ?? 0;
      pixels[at] = packed.readUInt8(y * (row + 1) + 1 + x) + added;
    }
  }
  return Buffer.concat(
    Array.from({ length: height }, (_, y) =>
      pixels.subarray((y + 1) * wide + each, (y + 2) * wide),
    ),
  );
}

/**
 * Reads a square PNG of eight bits a channel, with an alpha channel or
 * without one.
 *
 * @param file - The file's bytes.
 * @returns The picture. Each pixel's alpha is 255 where the file has
 *   none.
 */
function pngPicture(file: Buffer): Picture {
  const { width = 0, height = 0 } = pngSize(file) ?? {};
  assert.equal(width, height, "the picture is a square");
  const [bits, kind, ...others] = file.subarray(24, 29);
  assert.deepEqual([bits, ...others], [8, 0, 0, 0]);
  assert.ok(kind === 2 || kind === 6, `the picture's kind is ${kind}`);
  const each = kind === 6 ? 4 : 3;
  const data: Array<Buffer> = [];
  for (let at = 8; at < file.length; at += file.readUInt32BE(at) + 12) {
    if (file.toString("latin1", at + 4, at + 8) === "IDAT") {
      data.push(file.subarray(at + 8, at + 8 + file.readUInt32BE(at)));
    }
  }
  const pixels = unfiltered(
    inflateSync(Buffer.concat(data)),
    width * each,
    height,
    each,
  );
  return {
    size: width,
    at: (x, y) => {
      const pixel = (y * width + x) * each;
      const channels = [...pixels.subarray(pixel, pixel + each)];
      return each === 4 ? channels : [...channels, 255];
    },
  };
}

/**
 * Checks that a picture shows the wheel from edge to edge, with nothing
 * around it.
 *
 * @param picture - The picture.
 */
function showsWheelAlone(picture: Picture): void {
  const { size } = picture;
  assert.ok(furthest(picture, size / 2) <= NEAR, `${size} pixels`);
  assert.equal(picture.at(0, 0)[3], 0, `${size}: the corner is clear`);
  assert.equal(picture.at(size / 2, size / 2)[3], 255);
}

describe("the app's icon", () => {
  test("is the header's color wheel, slice by slice", () => {
    const wheel = headerWheel();
    const slices = [...repositoryText(`${UI}/favicon.svg`).matchAll(SLICE)];
    assert.equal(slices.length, SLICES);
    for (const [index, [, code = "", x = "", y = ""]] of slices.entries()) {
      const starts = wheel.from + (index * 360) / SLICES;
      const found = direction(Number(x) - 32, Number(y) - 32);
      const off = Math.abs(((found - starts + 540) % 360) - 180);
      assert.ok(off < 0.2, `slice ${index + 1} starts at ${found} degrees`);
      const wanted = colorTowards(wheel, starts + 180 / SLICES);
      assert.ok(
        apart(wanted, rgbOf(code)) <= 1,
        `slice ${index + 1} is ${code}, and the wheel there ${String(wanted.map(Math.round))}`,
      );
    }
  });

  test("fills its box, as a disc with nothing around it", () => {
    const svg = repositoryText(`${UI}/favicon.svg`);
    assert.match(svg, /^<svg [^>]*viewBox="0 0 64 64">/);
    assert.match(svg, /<mask id="disc"><circle cx="32" cy="32" r="32" /);
    assert.match(svg, /<g mask="url\(#disc\)"/);
    assert.doesNotMatch(svg, /<rect/);
  });

  test("has a fallback at 16, 32, 48 and 256 pixels that shows the same wheel", async () => {
    const pictures = icoPictures(await iconBytes("favicon.ico"));
    assert.deepEqual(
      pictures.map(({ size }) => size),
      [16, 32, 48, 256],
    );
    for (const picture of pictures) {
      showsWheelAlone(picture);
    }
  });

  test("has a form for a Linux desktop, at 256 pixels, that shows the same wheel", async () => {
    const picture = pngPicture(await iconBytes("desktop.png"));
    assert.equal(picture.size, 256);
    showsWheelAlone(picture);
  });

  test("has a form for a home screen that shows the same wheel, with no transparent part", async () => {
    const picture = pngPicture(await iconBytes("apple-touch-icon.png"));
    assert.equal(picture.size, 180);
    assert.ok(furthest(picture, 68) <= NEAR);
    const ground = paletteColor("--gofurs-night-purple");
    for (const [x, y] of [
      [0, 0],
      [179, 0],
      [0, 179],
      [179, 179],
    ] as const) {
      assert.ok(apart(ground, picture.at(x, y)) <= 1, `the corner ${x},${y}`);
    }
  });

  test("is named by every page: the fallback first, then the one that stays sharp, then the home screen's", () => {
    for (const [page, folder] of [
      ["index.html", "/"],
      ["user-manual.html", ""],
      ["disclosure.html", ""],
    ] as const) {
      const links = readMarkup(repositoryText(`${UI}/${page}`))
        .elements.filter(({ name, attributes }) => {
          const rel = attributes.get("rel") ?? "";
          return name === "link" && rel.includes("icon");
        })
        .map(({ attributes }) => Object.fromEntries(attributes));
      assert.deepEqual(
        links,
        [
          { rel: "icon", href: `${folder}favicon.ico`, sizes: "32x32" },
          {
            rel: "icon",
            href: `${folder}favicon.svg`,
            type: "image/svg+xml",
          },
          {
            rel: "apple-touch-icon",
            href: `${folder}apple-touch-icon.png`,
          },
        ],
        page,
      );
    }
  });
});

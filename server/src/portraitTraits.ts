/** The keyword lists a generated portrait is mixed from, PFP-style: one pick per slot. The style itself comes from
 *  STYLE_PROMPT and the reference images; these only make each character different. */

/** Written from the built-in portraits (web/src/images/portraits): what they all have in common. */
export const STYLE_PROMPT = [
  'Stylised 3D cartoon character render in the style of a modern Pixar/Disney animated film.',
  'One adult character, full body from head to toe with shoes fully visible, centred, standing in a relaxed three-quarter pose, looking at the viewer.',
  'Plain pure-white studio background with a soft contact shadow under the feet, nothing else in the scene.',
  'Soft even studio lighting, big expressive eyes, soft skin shading, realistic fabric textures.',
  'Portrait orientation, 2:3 (1024x1536). No text, logos, watermarks or frames.',
  'Match the style of the attached reference images, but make a new, different person.',
].join(' ');

export type Gender = 'woman' | 'man' | 'person';

export const TRAITS = {
  gender: ['woman', 'man', 'person'] as Gender[],
  age: ['early 20s', 'mid-20s', 'late 20s', 'early 30s', 'mid-30s', 'late 30s'],
  skin: ['fair', 'light', 'olive', 'tan', 'golden-brown', 'brown', 'deep brown', 'dark'],
  face: ['freckles', 'dimples', 'rosy cheeks', 'a gap-toothed grin', 'a beauty mark', 'thick eyebrows', 'laugh lines'],
  facialHair: ['a neat beard', 'light stubble', 'a moustache', 'a goatee', 'a full beard'],
  hairstyle: ['space buns', 'a messy top knot', 'a sleek bob', 'a pixie cut', 'long loose waves', 'two braids', 'box braids', 'an afro',
    'short curls', 'a buzz cut', 'an undercut', 'a side part', 'slicked-back hair', 'a mullet', 'a high ponytail', 'a shaggy cut with bangs',
    'locs tied up', 'a shaved head'],
  hairColor: ['black', 'dark brown', 'chestnut', 'auburn', 'ginger', 'blonde', 'silver-grey', 'pastel pink', 'black with teal tips', 'platinum'],
  extra: ['round glasses', 'thick black-framed glasses', 'sunglasses pushed up on the head', 'a beanie', 'a baseball cap', 'a bucket hat',
    'headphones around the neck', 'hoop earrings', 'a scarf', 'a lanyard with an ID badge'],
  top: ['an oversized hoodie', 'a chunky cardigan over a tee', 'an argyle sweater over a collared shirt', 'a denim jacket over a tee', 'a bomber jacket',
    'a graphic tee', 'a turtleneck', 'a flannel shirt', 'a blazer over a tee', 'a puffer vest over a long-sleeve', 'a lab coat', 'a work apron over a shirt',
    'a varsity jacket', 'a knitted sweater vest', 'a linen shirt'],
  bottom: ['wide cargo jeans', 'chinos', 'pleated trousers', 'denim overalls', 'joggers', 'corduroy pants', 'straight jeans', 'shorts'],
  skirt: ['a midi skirt', 'a pleated skirt'],
  shoes: ['chunky sneakers', 'clogs', 'Chelsea boots', 'high-top sneakers', 'loafers', 'hiking boots', 'canvas slip-ons', 'running shoes'],
  palette: ['earthy neutrals', 'black and denim', 'soft pastels', 'bold primary colours', 'forest green and cream', 'navy and mustard',
    'terracotta and sand', 'lavender and grey', 'red and white'],
  prop: ['a laptop', 'a sketchbook and a stylus', 'a coffee cup', 'a clipboard', 'a tablet', 'a camera', 'a mug and a book', 'a skateboard',
    'a notebook and a pencil', 'a potted plant', 'a magnifying glass', 'a paint palette and brush', 'a tote bag', 'a measuring tape',
    'a stack of books', 'a game controller', 'a rolled-up blueprint', 'a microphone'],
  pose: ['hands in pockets', 'waving', 'giving a thumbs up', 'holding the prop to the chest', 'arms relaxed at the sides', 'mid-step, walking forward',
    'one hand on the hip'],
  expression: ['a warm smile', 'a confident smirk', 'a curious look', 'laughing', 'a friendly grin', 'a calm, kind look'],
};

export interface PortraitTraits {
  gender: Gender; age: string; skin: string; face: string; facialHair: string | null; hairstyle: string; hairColor: string;
  extra: string | null; top: string; bottom: string; shoes: string; palette: string; prop: string; pose: string; expression: string;
}

/** Hairstyles that leave nothing to put a hat on, or that a hat would hide. */
const NO_HAT_HAIR = new Set(['space buns', 'a messy top knot', 'a shaved head', 'a high ponytail', 'locs tied up', 'an afro']);
const HATS = new Set(['a beanie', 'a baseball cap', 'a bucket hat', 'sunglasses pushed up on the head']);
const BALD = new Set(['a shaved head', 'a buzz cut']);

type Rand = () => number;
const pick = <T>(list: readonly T[], rand: Rand): T => list[Math.floor(rand() * list.length) % list.length];
const maybe = <T>(list: readonly T[], chance: number, rand: Rand): T | null => (rand() < chance ? pick(list, rand) : null);

/** One random character, of `gender` when given. `rand` is Math.random unless a test passes its own. */
export function pickTraits(rand: Rand = Math.random, only?: Gender): PortraitTraits {
  const gender = only ?? pick(TRAITS.gender, rand);
  const hairstyle = pick(TRAITS.hairstyle, rand);
  const extras = TRAITS.extra.filter((x) => !(HATS.has(x) && NO_HAT_HAIR.has(hairstyle)));
  const skirtOk = gender !== 'man';
  return {
    gender, age: pick(TRAITS.age, rand), skin: pick(TRAITS.skin, rand), face: pick(TRAITS.face, rand),
    facialHair: gender === 'man' ? maybe(TRAITS.facialHair, 0.5, rand) : null,
    hairstyle, hairColor: pick(TRAITS.hairColor, rand), extra: maybe(extras, 0.6, rand),
    top: pick(TRAITS.top, rand),
    bottom: skirtOk && rand() < 0.2 ? pick(TRAITS.skirt, rand) : pick(TRAITS.bottom, rand),
    shoes: pick(TRAITS.shoes, rand), palette: pick(TRAITS.palette, rand), prop: pick(TRAITS.prop, rand),
    pose: pick(TRAITS.pose, rand), expression: pick(TRAITS.expression, rand),
  };
}

/** The whole prompt: the shared style, then this character. */
export function portraitPrompt(t: PortraitTraits): string {
  const who = t.gender === 'person' ? 'non-binary person' : t.gender;
  const hair = BALD.has(t.hairstyle) ? t.hairstyle : `${t.hairColor} hair in ${t.hairstyle}`;
  const character = `Character: a ${who} in their ${t.age} with ${t.skin} skin and ${t.face}${t.facialHair ? `, ${t.facialHair}` : ''}, ${hair}`
    + `${t.extra ? `, ${t.extra}` : ''}; wearing ${t.top}, ${t.bottom} and ${t.shoes} in a ${t.palette} palette; ${t.pose}, holding ${t.prop}, with ${t.expression}.`;
  return `${STYLE_PROMPT}\n\n${character}\n\nUse your image generation tool to create exactly one image. Do not write code or any files.`;
}

export const EDITOR_FONT_FAMILIES = [
  { label: 'Nirmala UI / Mangal (PDF Hindi Match)', value: '"Nirmala UI", "Mangal", "Noto Sans Devanagari", sans-serif' },
  { label: 'Noto Sans Devanagari (Hindi + Eng)', value: '"Noto Sans Devanagari", "Mangal", sans-serif' },
  { label: 'Mangal (Windows Hindi)', value: '"Mangal", "Noto Sans Devanagari", sans-serif' },
  { label: 'Arial / Sans-Serif', value: 'Arial, "Noto Sans Devanagari", sans-serif' },
  { label: 'Times New Roman (Serif)', value: '"Times New Roman", "Noto Sans Devanagari", serif' },
  { label: 'Georgia', value: 'Georgia, "Noto Sans Devanagari", serif' },
  { label: 'Courier New (Mono)', value: '"Courier New", monospace' },
];

export function ensureHindiFontsLoaded() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('dhamaka-hindi-fonts')) return;
  const link = document.createElement('link');
  link.id = 'dhamaka-hindi-fonts';
  link.rel = 'stylesheet';
  link.href =
    'https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;500;600;700;800&display=swap';
  document.head.appendChild(link);
}

// Ordered Kruti Dev 010 / DevLys 010 -> Unicode Devanagari mapping (longer tokens first)
const KD_MAP: Array<[string, string]> = [
  ['\u00a1', '\u0901'], ['\u00a3', '\u0903'], ['\u00a5', '\u090b'], ['\u00a9', '\u0930\u094d\u092f'],
  ['\u00aa', '\u094d\u0930'], ['\u00ab', '\u0924\u094d\u0930'], ['\u00ac', '\u0915\u094d\u0930'],
  ['\u00ae', '\u0926\u094d\u0930'], ['\u00af', '\u092a\u094d\u0930'], ['\u00b0', '\u0903'],
  ['\u00b1', '\u0930\u094d\u0902'], ['\u00b5', '\u0901'], ['\u00b7', '\u0915\u094d\u0924'],
  ['\u00b8', '\u0926\u094d\u0926'], ['\u00ba', '\u0926\u094d\u0935'], ['\u00bb', '\u0926\u094d\u0927'],
  ['\u00bc', '\u0926\u094d\u092e'], ['\u00bd', '\u0926\u094d\u092f'], ['\u00be', '\u0926\u094d\u0935'],
  ['\u00bf', '\u0939\u094d\u092e'], ['\u00c0', '\u0939\u094d\u092f'], ['\u00c1', '\u0939\u094d\u0930'],
  ['\u00c2', '\u0939\u094d\u0932'], ['\u00c3', '\u0939\u094d\u0935'], ['\u00c5', '\u090a'],
  ['\u00c6', '\u0930\u094d'], ['\u00c7', '\u091f\u094d\u091f'], ['\u00c8', '\u091f\u094d\u0920'],
  ['\u00c9', '\u0921\u094d\u0921'], ['\u00ca', '\u0921\u094d\u0922'], ['\u00cb', '\u0926\u094d\u0917'],
  ['\u00cc', '\u0926\u094d\u0918'], ['\u00cd', '\u0926\u094d\u0926'], ['\u00ce', '\u0926\u094d\u0927'],
  ['\u00cf', '\u0926\u094d\u092c'], ['\u00d0', '\u0926\u094d\u092d'], ['\u00d1', '\u0926\u094d\u092e'],
  ['\u00d2', '\u0926\u094d\u092f'], ['\u00d3', '\u0926\u094d\u0935'], ['\u00d4', '\u0915\u094d\u0915'],
  ['\u00d5', '\u0915\u094d\u0924'], ['\u00d6', '\u0915\u094d\u0930'], ['\u00d7', '\u0917\u094d\u0930'],
  ['\u00d8', '\u0915\u094d\u0930'], ['\u00d9', '\u0924\u094d\u0924'], ['\u00da', '\u0928\u094d\u0928'],
  ['\u00db', '\u092a\u094d\u0924'], ['\u00dc', '\u0936\u094d\u091a'], ['\u00dd', '\u0936\u094d\u0935'],
  ['\u00de', '\u0936\u094d\u0930'], ['\u00df', '\u0938\u094d\u0924\u094d\u0930'], ['\u00e0', '\u0939\u094d\u0928'],
  ['\u00e1', '\u0939\u094d\u092e'], ['\u00e2', '\u0939\u094d\u092f'], ['\u00e3', '\u0939\u094d\u0930'],
  ['\u00e4', '\u0939\u094d\u0932'], ['\u00e5', '\u0939\u094d\u0935'], ['\u00e6', '\u0915\u094d\u0937'],
  ['\u00e7', '\u0924\u094d\u0930'], ['\u00e8', '\u091c\u094d\u091e'], ['\u00e9', '\u0936\u094d\u0930'],
  ['\u00f1', '\u0902'], ['\u00f7', '\u090b'], ['\u00f8', '\u094d\u0930'], ['\u00fa', '\u0930\u0941'],
  ['\u00fb', '\u0930\u0942'], ['\u0152', '\u0915\u094d\u0924'], ['\u0153', '\u0924\u094d\u0924'],
  ['\u0160', '\u0940'], ['\u0178', '\u0930\u094d\u0940'], ['\u0192', '\u090b'], ['\u02c6', '\u0947'],
  ['\u02dc', '\u094d'], ['\u2013', '-'], ['\u2014', '-'], ['\u2018', '\u0936\u094d'], ['\u2019', '\u0936\u094d'],
  ['\u201c', '\u0937\u094d'], ['\u201d', '\u0937\u094d'], ['\u2020', '\u0926\u094d\u0930'],
  ['\u2021', '\u092a\u094d\u0930'], ['\u2026', '\u0903'], ['\u2030', '\u0930\u0941'], ['\u2039', '\u0936\u094d\u0930'],
  ['\u2122', '\u0924\u094d\u0924'],

  // Multi-character Kruti Dev / DevLys vowels & conjuncts
  ['vkS', '\u0914'], ['vks', '\u0913'], ['vk', '\u0906'], ['vW', '\u0911'],
  ['bZ', '\u0908'], [',s', '\u0910'], ['mQ', '\u090a'], ['_k', '\u090b'],
  ['Q+', '\u095e'], ['t+', '\u095b'], ['d+', '\u0958'], ['[k+', '\u0959'], ['x+', '\u095a'],
  ['M+', '\u095c'], ['<+', '\u095d'], ['T+', '\u095b\u094d'], ['D+', '\u0958\u094d'],
  ['iz', '\u092a\u094d\u0930'], ['=k', '\u0924\u094d\u0930'], ['{k', '\u0915\u094d\u0937'],
  ['Kk', '\u091c\u094d\u091e\u093e'], ['Jk', '\u0936\u094d\u0930\u093e'],
  ['|k', '\u0926\u094d\u092f\u093e'], ['};', '\u0926\u094d\u092f'], ['};k', '\u0926\u094d\u092f\u093e'],
  ['[k', '\u0916'], ['?k', '\u0918'], ['Fk', '\u0925'], ['Hk', '\u092d'],
  ['.k', '\u0923'], ['"k', '\u0937'], ["'k", '\u0936'], ['\u201ck', '\u0937'], ['\u2019k', '\u0936'],
  ['\u2018k', '\u0936'], ['\u201dk', '\u0937'], ['\u0936\u094dk', '\u0936'], ['\u0937\u094dk', '\u0937'],
  ['ks', '\u094b'], ['kS', '\u094c'], ['kW', '\u0949'],
  ['?k', '\u0918'], ['Ã', '\u0915\u094d\u0930'], ['Ø', '\u0915\u094d\u0930'],
  ['nz', '\u0926\u094d\u0930'], ['xz', '\u0917\u094d\u0930'], ['cz', '\u092c\u094d\u0930'],
  ['oz', '\u0935\u094d\u0930'], ['ez', '\u092e\u094d\u0930'], ['tz', '\u091c\u094d\u0930'],
  ['dz', '\u0915\u094d\u0930'], ['\u0924\u094d\u0924', '\u0924\u094d\u0924'],
  ['~', '\u094d'],

  // Single-character Kruti Dev / DevLys consonants, half-forms & matras
  ['v', '\u0905'], ['b', '\u0907'], ['m', '\u0909'], [',', '\u090f'],
  ['d', '\u0915'], ['D', '\u0915\u094d'], ['[', '\u0916\u094d'],
  ['x', '\u0917'], ['X', '\u0917\u094d'], ['?', '\u0918\u094d'],
  ['p', '\u091a'], ['P', '\u091a\u094d'], ['N', '\u091b'],
  ['t', '\u091c'], ['T', '\u091c\u094d'], ['>', '\u091d'],
  ['V', '\u091f'], ['B', '\u0920'], ['M', '\u0921'], ['<', '\u0922'], ['.', '\u0923\u094d'],
  ['r', '\u0924'], ['R', '\u0924\u094d'], ['F', '\u0925\u094d'],
  ['n', '\u0926'], ['/', '\u0927'], ['u', '\u0928'], ['U', '\u0928\u094d'],
  ['i', '\u092a'], ['I', '\u092a\u094d'], ['Q', '\u092b'], ['¶', '\u092b\u094d'],
  ['c', '\u092c'], ['C', '\u092c\u094d'], ['H', '\u092d\u094d'],
  ['e', '\u092e'], ['E', '\u092e\u094d'], [';', '\u092f'], ['j', '\u0930'],
  ['y', '\u0932'], ['Y', '\u0932\u094d'], ['o', '\u0935'], ['O', '\u0935\u094d'],
  ["'", '\u0936\u094d'], ['"', '\u0937\u094d'], ['l', '\u0938'], ['L', '\u0938\u094d'],
  ['g', '\u0939'], ['G', '\u0939\u094d'],
  ['{', '\u0915\u094d\u0937\u094d'], ['=', '\u0924\u094d\u0930'], ['K', '\u091c\u094d\u091e'], ['J', '\u0936\u094d\u0930'],
  ['|', '\u0926\u094d\u092f'], ['}', '\u0926\u094d\u0935'],
  ['k', '\u093e'], ['h', '\u0940'], ['q', '\u0941'], ['w', '\u0942'],
  ['`', '\u0943'], ['s', '\u0947'], ['S', '\u0948'], ['W', '\u0945'],
  ['a', '\u0902'], ['\u00a1', '\u0901'], ['%', '\u0903'],
  ['z', '\u094d\u0930'], ['A', '\u0964'],
  ['0', '0'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'],
  ['5', '5'], ['6', '6'], ['7', '7'], ['8', '8'], ['9', '9'],
];

const CHHOTI_I_TOKEN = '\uE001';
const REPH_TOKEN = '\uE002';

export function convertKrutiDevOrDevLysToUnicode(input: string): string {
  if (!input || !input.trim()) return input;
  // Already Unicode Devanagari -> return unchanged
  if (/[\u0900-\u097F]/.test(input)) return input;

  let text = input;

  // Protect bZ (ई) before turning Z into Reph token
  text = text.replace(/bZ/g, '\u0908');
  text = text.replace(/f/g, CHHOTI_I_TOKEN);
  text = text.replace(/Z/g, REPH_TOKEN);

  for (const [src, dst] of KD_MAP) {
    if (text.includes(src)) {
      text = text.split(src).join(dst);
    }
  }

  // Normalize common vowel combinations
  text = text
    .replace(/\u0905\u093e\u0947/g, '\u0913')
    .replace(/\u0905\u093e\u0948/g, '\u0914')
    .replace(/\u0905\u093e/g, '\u0906')
    .replace(/\u0905\u094b/g, '\u0913')
    .replace(/\u0905\u094c/g, '\u0914')
    .replace(/\u090f\u0947/g, '\u0910')
    .replace(/\u093e\u0947/g, '\u094b')
    .replace(/\u093e\u0948/g, '\u094c')
    .replace(/\u094d\u093e/g, '');

  // Reposition chhoti 'i' matra (f) after full consonant cluster (including half-consonants & nukta)
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === CHHOTI_I_TOKEN) {
      let j = i + 1;
      while (j < chars.length) {
        const ch = chars[j];
        const isCons = ch >= '\u0915' && ch <= '\u0939' || ch >= '\u0958' && ch <= '\u095f';
        if (!isCons) break;
        j++;
        if (j < chars.length && chars[j] === '\u093c') j++; // nukta
        if (j < chars.length && chars[j] === '\u094d') {
          j++; // halant -> continue to next consonant in conjunct
          continue;
        }
        break;
      }
      chars.splice(i, 1);
      const insertAt = Math.max(i, j - 1);
      chars.splice(insertAt, 0, '\u093f');
    }
  }
  text = chars.join('');

  // Reposition Reph (Z -> र्) before preceding consonant cluster & its matras
  const out = Array.from(text);
  for (let i = 0; i < out.length; i++) {
    if (out[i] === REPH_TOKEN) {
      let j = i - 1;
      // Skip trailing matras / anusvara / chandrabindu
      while (
        j >= 0 &&
        ((out[j] >= '\u093e' && out[j] <= '\u094c') ||
          out[j] === '\u093f' ||
          out[j] === '\u0901' ||
          out[j] === '\u0902' ||
          out[j] === '\u0903' ||
          out[j] === '\u093c')
      ) {
        j--;
      }
      // Step back over base consonant and any preceding half-consonants
      if (j >= 0) j--;
      while (j >= 1 && out[j] === '\u094d') {
        j -= 2;
      }
      const insertAt = Math.max(0, j + 1);
      out.splice(i, 1);
      out.splice(insertAt, 0, '\u0930', '\u094d');
      i++;
    }
  }

  return out.join('').replace(/\uE001/g, '\u093f').replace(/\uE002/g, '\u0930\u094d');
}

export function looksLikeKrutiOrDevLysText(text: string): boolean {
  if (!text || /[\u0900-\u097F]/.test(text)) return false;
  const tokens = text.match(
    /\b(dh|fd|esa|gS|;g|vkSj|dk|ds|ls|us|dks|iz|fu|lf|Hkkjr|fcgkj|lsok|egksn;|fnukad)\b/g
  );
  return (tokens?.length || 0) >= 2;
}

export function hasBrokenHindiGlyphs(text: string): boolean {
  if (!text) return false;
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uE000-\uF8FF\uFFFD\u25A0-\u25FF]/.test(text)) return true;
  if (/[^\u0904-\u0939\u0958-\u0963\s\u200C\u200D][\u093E-\u094D\u0901-\u0903]/.test(text)) return true;
  if (/[\u0900-\u097F]/.test(text) && /[^\u0020-\u007E\u0900-\u097F\u200C\u200D\u2010-\u2027\u20B9\r\n\t]/.test(text)) return true;
  return false;
}

export function repairExtractedHindiText(input: string): string {
  if (!input) return input;
  let text = input.replace(/\u0000/g, '');
  if (/[\u0900-\u097F]/.test(text)) {
    // Move visual-order chhoti 'i' (\u093f) placed before a consonant cluster to logical order
    text = text.replace(
      /(^|[^\u0915-\u0939\u0958-\u095F\u093c])\u093f([\u0915-\u0939\u0958-\u095F]\u093c?(?:\u094d[\u0915-\u0939\u0958-\u095F]\u093c?)*)/g,
      '$1$2\u093f'
    );
    // Fix common visual 'pari/sari/kari/hari' prefixes
    text = text.replace(
      /([\u0915\u092a\u0938\u0939])\u093f\u0930([\u0915-\u0939])/g,
      '$1\u0930\u093f$2'
    );
  }
  return text;
}
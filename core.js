/**
 * core.js — logique pure de MonCarnetDeRecette (sans DOM).
 * Utilisée par index.html (navigateur) et par les tests (Node).
 *
 * Recette (objet) :
 * { id, title, folder, aliases[], tags[], portions, view, photos[],
 *   summary, ing[{q,u,n}], steps[], nutri, comments, created, updated }
 * - ing.q : quantité (nombre) ou null si non chiffrée
 * - ing.u : 'g' | 'ml' (unités SI stockées) | autre unité libre ('gousse') | ''
 * - portions : nombre de portions de la recette d'origine (base des quantités)
 * - view : nombre de portions choisi au curseur (sauvé)
 */
(function (root) {
  'use strict';

  /* ---------- Unités ---------- */

  /** Unités reconnues à la saisie : alias -> [type, facteur vers g ou ml]. */
  const UNITS = {
    mg: ['g', 0.001], g: ['g', 1], gr: ['g', 1], gramme: ['g', 1], grammes: ['g', 1],
    kg: ['g', 1000], kilo: ['g', 1000], kilos: ['g', 1000],
    oz: ['g', 28.3495], once: ['g', 28.3495], onces: ['g', 28.3495],
    lb: ['g', 453.592], lbs: ['g', 453.592], livre: ['g', 453.592], livres: ['g', 453.592],
    ml: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100], l: ['ml', 1000], litre: ['ml', 1000], litres: ['ml', 1000],
    'fl oz': ['ml', 29.5735],
    'c. à soupe': ['ml', 15], 'c. a soupe': ['ml', 15], 'cuillère à soupe': ['ml', 15], 'cuillères à soupe': ['ml', 15],
    'c.à.s': ['ml', 15], càs: ['ml', 15], cs: ['ml', 15], tbsp: ['ml', 15],
    'c. à café': ['ml', 5], 'c. a café': ['ml', 5], 'cuillère à café': ['ml', 5], 'cuillères à café': ['ml', 5],
    'c.à.c': ['ml', 5], càc: ['ml', 5], cc: ['ml', 5], tsp: ['ml', 5],
    tasse: ['ml', 240], tasses: ['ml', 240], cup: ['ml', 240], cups: ['ml', 240]
  };
  // Alias triés du plus long au plus court (« fl oz » avant « oz »).
  const ALIASES = Object.keys(UNITS).sort((a, b) => b.length - a.length);

  /** Unités de comptage libres (non converties, juste multipliées). */
  const FREE_UNITS = ['gousse', 'gousses', 'tranche', 'tranches', 'pincée', 'pincées', 'sachet', 'sachets',
    'boîte', 'boîtes', 'brin', 'brins', 'feuille', 'feuilles', 'botte', 'bottes', 'pièce', 'pièces',
    'filet', 'noix', 'poignée', 'poignées', 'bouquet', 'zeste'];

  const FRACT = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };

  /** Lit un nombre : « 2 », « 2,5 », « 1/2 », « 1 1/2 », « ½ ». Renvoie [valeur, reste] ou null. */
  function readNumber(s) {
    let m = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)/);           // 1 1/2
    if (m) return [+m[1] + m[2] / m[3], s.slice(m[0].length)];
    m = s.match(/^(\d+)\s*\/\s*(\d+)/);                       // 1/2
    if (m) return [m[1] / m[2], s.slice(m[0].length)];
    m = s.match(/^(\d+)?\s*([½¼¾⅓⅔])/);                       // 1½ ou ½
    if (m) return [(+m[1] || 0) + FRACT[m[2]], s.slice(m[0].length)];
    m = s.match(/^\d+(?:[.,]\d+)?/);                          // 2 ou 2,5
    if (m) return [parseFloat(m[0].replace(',', '.')), s.slice(m[0].length)];
    return null;
  }

  /**
   * Lit une ligne d'ingrédient (« 200 g chocolat ») et la convertit en SI.
   * @returns {{q:number|null,u:string,n:string}}
   */
  function parseIngredient(line) {
    const s = String(line).trim().replace(/^[-*•]\s*/, '');
    const num = readNumber(s);
    if (!num) return { q: null, u: '', n: s };
    let [q, rest] = num;
    rest = rest.trim();
    const low = rest.toLowerCase();
    for (const a of ALIASES) {
      if (low.startsWith(a) && (low.length === a.length || /[\s.']/.test(low[a.length]))) {
        const [u, f] = UNITS[a];
        return { q: q * f, u, n: cleanName(rest.slice(a.length)) };
      }
    }
    const w = low.split(/\s+/)[0];
    if (FREE_UNITS.includes(w)) return { q, u: w, n: cleanName(rest.slice(w.length)) };
    return { q, u: '', n: cleanName(rest) };
  }

  /** Retire « de », « d' » au début du nom. */
  function cleanName(s) {
    return s.trim().replace(/^\.\s*/, '').replace(/^(de |d'|d’)/i, '').trim();
  }

  /** Formate un nombre en français, arrondi lisible. */
  function fmtNum(x) {
    let v;
    if (x >= 100) v = Math.round(x / 5) * 5;
    else if (x >= 10) v = Math.round(x);
    else v = Math.round(x * 10) / 10;
    return String(v).replace('.', ',');
  }

  /** Formate en fractions simples (¼ ½ ¾) pour tasses et cuillères. */
  function fmtFrac(x) {
    const q = Math.round(x * 4) / 4;
    if (q === 0) return fmtNum(x);
    const i = Math.floor(q), r = q - i;
    const f = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' }[r];
    return (i ? String(i) : '') + f;
  }

  /**
   * Affiche une quantité SI dans le système choisi.
   * @param {number} q quantité en g ou ml
   * @param {string} u 'g' | 'ml' | autre
   * @param {'metric'|'us'|'cups'} sys
   */
  function displayQty(q, u, sys) {
    if (q == null) return '';
    if (u === 'g') {
      if (sys === 'us') return q >= 453.592 ? fmtNum(q / 453.592) + ' lb' : fmtNum(q / 28.3495) + ' oz';
      return q >= 1000 ? fmtNum(q / 1000) + ' kg' : fmtNum(q) + ' g';
    }
    if (u === 'ml') {
      if (sys === 'us') return fmtNum(q / 29.5735) + ' fl oz';
      if (sys === 'cups') {
        if (q >= 60) return fmtFrac(q / 240) + ' tasse' + (q / 240 > 1.1 ? 's' : '');
        if (q >= 15) return fmtFrac(q / 15) + ' c. à soupe';
        return fmtFrac(q / 5) + ' c. à café';
      }
      return q >= 1000 ? fmtNum(q / 1000) + ' l' : fmtNum(q) + ' ml';
    }
    return fmtNum(q) + (u ? ' ' + u : '');
  }

  /** Quantité recalculée pour n portions. */
  function scale(q, base, n) {
    if (q == null) return null;
    return base > 0 ? q * n / base : q;
  }

  /** Ligne d'ingrédient affichée, pour n portions et le système d'unités. */
  function ingLine(i, base, n, sys) {
    const q = displayQty(scale(i.q, base, n), i.u, sys);
    return (q ? q + ' ' : '') + i.n;
  }

  /** Lignes d'ingrédients non recalculables (sans quantité). */
  function unscalable(ing) {
    return ing.filter(i => i.q == null && i.n);
  }

  /**
   * Lignes dont l'unité n'est pas reconnue : quantité sans unité, suivie d'un mot puis « de »
   * (ex. « 2 verres de lait »). Sinon la quantité serait comptée comme des pièces (CSC 5.3).
   */
  function unknownUnit(ing) {
    return ing.filter(i => i.q != null && !i.u && /^\S+\s+(de\s|d'|d’)/i.test(i.n));
  }

  /** Ingrédients à vérifier avant d'enregistrer : sans quantité ou unité inconnue. */
  function toCheck(ing) {
    return ing.filter(i => (i.q == null && i.n) || unknownUnit([i]).length);
  }

  /* ---------- Markdown ---------- */

  const SECTIONS = [
    ['summary', 'Résumé'],
    ['ing', 'Ingrédients'],
    ['steps', 'Étapes'],
    ['nutri', 'Valeurs nutritionnelles (par portion)'],
    ['comments', 'Commentaires']
  ];

  const list = s => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
  const oneLine = s => String(s).replace(/\s*\n\s*/g, ' ').trim();

  /** Recette vide. */
  function emptyRecipe() {
    return { id: '', title: '', folder: '', aliases: [], tags: [], portions: 4, view: 4, photos: [],
      summary: '', ing: [], steps: [], nutri: '', nutriEst: false, comments: '', created: '', updated: '' };
  }

  /**
   * Recette -> Markdown.
   * opts.n : portions à écrire (export) ; opts.sys : unités ; opts.meta : en-tête complet (stockage)
   * opts.folderName : nom lisible du dossier (export) ; opts.images : liens images
   */
  function toMarkdown(r, opts = {}) {
    const n = opts.n || r.portions, sys = opts.sys || 'metric';
    const head = opts.meta
      ? { id: r.id, dossier: r.folder, raccourcis: r.aliases.join(', '), tags: r.tags.join(', '),
          portions: r.portions, portions_vues: r.view, photos: r.photos.join(', '), nutri_estimee: r.nutriEst ? 'oui' : '',
          cree: r.created, modifie: r.updated }
      : { dossier: opts.folderName || '', tags: r.tags.join(', '), portions: n };
    let md = '---\n' + Object.entries(head).map(([k, v]) => `${k}: ${oneLine(v ?? '')}`).join('\n') + '\n---\n\n';
    md += `# ${oneLine(r.title || 'Sans titre')}\n\n`;
    for (const img of opts.images || []) md += `![photo](${img})\n\n`;
    if (r.summary) md += `## Résumé\n\n${r.summary.trim()}\n\n`;
    if (r.ing.length) {
      md += `## Ingrédients\n\n` + (opts.meta ? '' : `Pour ${n} portion${n > 1 ? 's' : ''}.\n\n`);
      md += r.ing.map(i => '- ' + ingLine(i, r.portions, n, opts.meta ? 'metric' : sys)).join('\n') + '\n\n';
    }
    if (r.steps.length) md += `## Étapes\n\n` + r.steps.map((s, k) => `${k + 1}. ${oneLine(s)}`).join('\n') + '\n\n';
    if (r.nutri) md += `## ${nutriTitle(r)}\n\n${r.nutri.trim()}\n\n`;
    if (r.comments) md += `## Commentaires\n\n${r.comments.trim()}\n\n`;
    return md.trimEnd() + '\n';
  }

  /**
   * Markdown -> recette. Accepte le format de stockage et le format d'export.
   * Les quantités sont relues et reconverties en SI.
   */
  function fromMarkdown(md) {
    const r = emptyRecipe();
    let text = String(md).replace(/\r\n/g, '\n');
    const fm = text.match(/^---\n([\s\S]*?)\n---\n?/);
    const h = {};
    if (fm) {
      fm[1].split('\n').forEach(l => { const m = l.match(/^([\w_]+):\s?(.*)$/); if (m) h[m[1]] = m[2].trim(); });
      text = text.slice(fm[0].length);
    }
    r.id = h.id || '';
    r.folder = h.dossier || '';
    r.aliases = list(h.raccourcis);
    r.tags = list(h.tags);
    r.portions = clampPortions(+h.portions || 4);
    r.view = clampPortions(+h.portions_vues || r.portions);
    r.photos = list(h.photos);
    r.created = h.cree || '';
    r.updated = h.modifie || '';
    r.nutriEst = h.nutri_estimee === 'oui';
    let cur = null;
    const buf = {};
    for (const line of text.split('\n')) {
      const t = line.match(/^#\s+(.*)$/);
      if (t && !r.title) { r.title = t[1].trim(); continue; }
      const s = line.match(/^##\s+(.*)$/);
      if (s) {
        const name = s[1].toLowerCase();
        const sec = SECTIONS.find(([, label]) => name.startsWith(label.toLowerCase().split(' ')[0]));
        cur = sec ? sec[0] : null;
        if (cur) buf[cur] = [];
        if (cur === 'nutri' && name.includes('estim')) r.nutriEst = true;
        continue;
      }
      if (cur) buf[cur].push(line);
    }
    const body = k => (buf[k] || []).join('\n').trim();
    r.summary = body('summary');
    r.nutri = body('nutri');
    r.comments = body('comments');
    r.ing = (buf.ing || []).filter(l => /^\s*[-*•]\s+/.test(l)).map(parseIngredient);
    r.steps = (buf.steps || []).map(l => l.match(/^\s*(?:\d+[.)]|[-*•])\s+(.*)$/)).filter(Boolean).map(m => m[1].trim());
    return r;
  }

  /** Limite le nombre de portions à 1..20 (curseur du CSC). */
  function clampPortions(n) {
    return Math.min(20, Math.max(1, Math.round(n) || 1));
  }

  /** Texte brut (export TXT). */
  function toText(r, opts = {}) {
    const n = opts.n || r.portions, sys = opts.sys || 'metric';
    const out = [r.title || 'Sans titre', '='.repeat((r.title || 'Sans titre').length), ''];
    if (r.summary) out.push(r.summary.trim(), '');
    if (r.ing.length) {
      out.push(`INGRÉDIENTS (pour ${n} portion${n > 1 ? 's' : ''})`);
      r.ing.forEach(i => out.push('- ' + ingLine(i, r.portions, n, sys)));
      out.push('');
    }
    if (r.steps.length) { out.push('ÉTAPES'); r.steps.forEach((s, k) => out.push(`${k + 1}. ${s}`)); out.push(''); }
    if (r.nutri) out.push(nutriTitle(r).toUpperCase(), r.nutri.trim(), '');
    if (r.comments) out.push('COMMENTAIRES', r.comments.trim(), '');
    return out.join('\n').trimEnd() + '\n';
  }

  /* ---------- Dossiers ---------- */

  /** Chemin lisible d'un dossier : « Plat principal / Gratins ». */
  function folderPath(folders, id) {
    const names = [];
    let f = folders.find(x => x.id === id), guard = 0;
    while (f && guard++ < 50) { names.unshift(f.name); f = folders.find(x => x.id === f.parent); }
    return names.join(' / ');
  }

  /** Ids du dossier et de tous ses sous-dossiers. */
  function descendants(folders, id) {
    const out = [id];
    for (let k = 0; k < out.length; k++) folders.filter(f => f.parent === out[k]).forEach(f => out.push(f.id));
    return out;
  }

  /** La recette est-elle visible dans le dossier (ou un sous-dossier), directement ou par raccourci ? */
  function inFolder(r, folders, id) {
    if (!id) return true;
    const ids = descendants(folders, id);
    return ids.includes(r.folder) || r.aliases.some(a => ids.includes(a));
  }

  /** Plan de suppression d'un dossier : sous-dossiers, recettes supprimées (dossier principal dedans), raccourcis à retirer. */
  function folderDeletePlan(folders, recipes, id) {
    const ids = descendants(folders, id);
    const del = recipes.filter(r => ids.includes(r.folder)).map(r => r.id);
    const unalias = recipes.filter(r => !del.includes(r.id) && r.aliases.some(a => ids.includes(a))).map(r => r.id);
    return { ids, del, unalias };
  }

  /** La recette a-t-elle tous les tags choisis ? */
  function hasTags(r, tags) { return tags.every(t => r.tags.includes(t)); }

  /** Lien : ajoute https:// si absent ; '' si vide. */
  function normUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    return /^[a-z][a-z0-9+.-]*:\/\//i.test(u) ? u : 'https://' + u.replace(/^\/+/, '');
  }

  /** Mots de cuisine et leur explication (CSC E15, docs/mots-de-cuisine.md). */
  const TERMS = {
    "Abaisser": "Étaler une pâte au rouleau pour la rendre fine.",
    "Arroser": "Verser du jus de cuisson sur un aliment pendant qu'il cuit.",
    "Assaisonner": "Ajouter sel, poivre, épices pour donner du goût.",
    "Badigeonner": "Étaler un liquide (œuf, beurre) avec un pinceau.",
    "Bain-marie": "Chauffer doucement un récipient posé dans une casserole d'eau chaude.",
    "Barder": "Entourer une viande de fines tranches de lard.",
    "Beurrer": "Étaler du beurre sur un moule ou un plat pour que rien ne colle.",
    "Blanchir": "Plonger quelques minutes dans l'eau bouillante, puis refroidir. Pour les œufs et le sucre : fouetter jusqu'à ce que le mélange devienne clair.",
    "Blondir": "Cuire doucement jusqu'à une couleur dorée claire.",
    "Bouquet garni": "Petit bouquet d'herbes (thym, laurier, persil) ficelé, retiré après cuisson.",
    "Braiser": "Cuire longtemps à couvert, avec peu de liquide.",
    "Brider": "Ficeler une volaille pour qu'elle garde sa forme.",
    "Brunoise": "Légumes coupés en tout petits dés.",
    "Canneler": "Faire des rainures sur un légume ou un fruit.",
    "Caraméliser": "Cuire le sucre jusqu'à ce qu'il devienne brun ; ou dorer un aliment grâce à son sucre.",
    "Chapelure": "Pain sec réduit en miettes.",
    "Chemiser": "Tapisser un moule (papier, beurre, biscuits).",
    "Chinois": "Passoire fine en forme de cône.",
    "Ciseler": "Couper en tout petits morceaux (herbes, oignon).",
    "Clarifier": "Rendre clair : séparer le blanc du jaune d'œuf, ou retirer le petit-lait du beurre fondu.",
    "Concasser": "Hacher grossièrement.",
    "Confire": "Cuire lentement dans du sucre ou de la graisse pour conserver.",
    "Coulis": "Sauce lisse de fruits ou de légumes mixés.",
    "Crémer": "Ajouter de la crème.",
    "Darne": "Tranche épaisse de gros poisson.",
    "Débarrasser": "Retirer un aliment de son récipient de cuisson pour le mettre ailleurs.",
    "Déglacer": "Verser un liquide dans la poêle chaude pour décoller les sucs.",
    "Dégorger": "Faire sortir l'eau d'un légume avec du sel ; ou le sang d'une viande dans l'eau froide.",
    "Dégraisser": "Retirer la graisse d'une sauce ou d'une viande.",
    "Délayer": "Mélanger une poudre avec un liquide sans faire de grumeaux.",
    "Dénoyauter": "Retirer le noyau.",
    "Dorer": "Cuire jusqu'à une jolie couleur brune ; ou badigeonner d'œuf pour colorer au four.",
    "Dresser": "Disposer joliment dans l'assiette.",
    "Ébouillanter": "Plonger rapidement dans l'eau bouillante.",
    "Écaler": "Retirer la coquille d'un œuf dur.",
    "Écailler": "Retirer les écailles d'un poisson.",
    "Écumer": "Retirer la mousse à la surface d'un liquide qui bout.",
    "Effiler": "Retirer les fils d'un légume ; ou couper en fines lamelles (amandes).",
    "Émincer": "Couper en tranches fines.",
    "Émulsionner": "Fouetter pour mélanger deux liquides qui ne se mélangent pas (huile et vinaigre).",
    "Enrober": "Recouvrir entièrement d'une couche (chocolat, sauce, pâte).",
    "Épépiner": "Retirer les pépins.",
    "Éplucher": "Retirer la peau.",
    "Escaloper": "Couper en tranches fines et en biais.",
    "Étuver": "Cuire à couvert, doucement, dans son propre jus.",
    "Évider": "Creuser l'intérieur d'un fruit ou d'un légume.",
    "Faire revenir": "Cuire à feu vif dans un peu de matière grasse pour colorer.",
    "Fariner": "Couvrir d'une fine couche de farine.",
    "Ficeler": "Attacher avec de la ficelle de cuisine.",
    "Flamber": "Arroser d'alcool chaud et l'allumer.",
    "Fleurer": "Saupoudrer le plan de travail de farine pour que la pâte ne colle pas.",
    "Foncer": "Garnir le fond et les bords d'un moule avec une pâte.",
    "Fontaine": "Farine en tas avec un creux au milieu pour y mettre les liquides.",
    "Fouetter": "Battre vivement avec un fouet.",
    "Frémir": "Chauffer un liquide juste avant l'ébullition (petites bulles).",
    "Fumet": "Bouillon concentré, souvent de poisson.",
    "Glacer": "Napper d'une couche brillante ; ou cuire des légumes avec beurre et sucre pour les rendre brillants.",
    "Gratiner": "Passer au four pour dorer le dessus.",
    "Hacher": "Couper en très petits morceaux.",
    "Inciser": "Faire de petites entailles avec un couteau.",
    "Infuser": "Laisser tremper dans un liquide chaud pour donner du goût.",
    "Julienne": "Légumes coupés en fins bâtonnets.",
    "Lier": "Épaissir une sauce (farine, fécule, jaune d'œuf).",
    "Lustrer": "Rendre brillant (beurre, gelée).",
    "Macérer": "Laisser tremper dans un liquide (alcool, sirop) pour parfumer.",
    "Mariner": "Laisser reposer dans une marinade pour parfumer et attendrir.",
    "Mijoter": "Cuire longtemps à feu doux.",
    "Mirepoix": "Carotte, oignon et céleri coupés en dés.",
    "Monter": "Fouetter pour rendre mousseux (blancs en neige, crème).",
    "Mouiller": "Ajouter un liquide pendant la cuisson.",
    "Napper": "Recouvrir d'une couche de sauce.",
    "Paner": "Couvrir de farine, d'œuf puis de chapelure.",
    "Parer": "Retirer les parties abîmées ou inutiles.",
    "Paupiette": "Fine tranche de viande roulée autour d'une farce.",
    "Pocher": "Cuire dans un liquide qui frémit.",
    "Pommade (beurre)": "Beurre ramolli, mou comme une crème.",
    "Puncher": "Imbiber un biscuit de sirop ou d'alcool.",
    "Quadriller": "Marquer des croisillons (au gril ou au couteau).",
    "Rafraîchir": "Passer sous l'eau froide pour arrêter la cuisson.",
    "Réduire": "Faire bouillir pour évaporer et épaissir.",
    "Relever": "Rendre plus épicé.",
    "Réserver": "Mettre de côté pour plus tard.",
    "Rissoler": "Faire dorer à feu vif.",
    "Roux": "Mélange de beurre et farine cuits, pour épaissir une sauce.",
    "Ruban": "Mélange œufs-sucre fouetté qui coule comme un ruban.",
    "Saisir": "Cuire à feu très vif au début pour colorer.",
    "Saupoudrer": "Parsemer d'une poudre (sucre, farine).",
    "Sauter": "Cuire vite à feu vif en remuant.",
    "Singer": "Saupoudrer de farine pour épaissir une sauce.",
    "Suer": "Cuire doucement pour faire sortir l'eau, sans colorer.",
    "Suprême": "Filet de volaille ; ou quartier d'agrume sans peau.",
    "Tamiser": "Passer au tamis pour enlever les grumeaux.",
    "Tamponner": "Passer du beurre sur une crème pour éviter une croûte.",
    "Tourner": "Tailler un légume en forme régulière ; ou mélanger doucement.",
    "Tremper": "Laisser dans un liquide.",
    "Trousser": "Replier les pattes d'une volaille.",
    "Vanner": "Remuer une sauce qui refroidit pour éviter une peau.",
    "Velouté": "Soupe ou sauce lisse et onctueuse.",
    "Zester": "Prélever la fine peau colorée d'un agrume.",
    "Zeste": "Fine peau colorée d'un agrume."
  };

  /** Expression qui reconnaît un mot de cuisine, conjugué ou au pluriel. */
  function termRx(term) {
    let w = term.replace(/\s*\(.*\)/, '').toLowerCase();
    let pre = '';
    if (w.startsWith('faire ')) { pre = 'fai(?:re|s|tes|t)\\s+'; w = w.slice(6); }
    let end;
    if (/[^i]er$/.test(w) || w === 'lier') end = w.slice(0, -2).replace(/e(?=[^e]*$)/, '[eè]').replace(/c$/, '[cç]') + '(?:er|e|es|ent|ez|ons|é|ée|és|ées|ant)';
    else if (/ire$/.test(w)) end = w.slice(0, -3) + 'i(?:re|s|t|sez|sent|sons|sant)';
    else if (/ir$/.test(w)) end = w.slice(0, -2) + 'i(?:r|s|t|ssez|ssent|ssons|ssant|e|es)';
    else end = w.replace(/\s+/g, '\\s+') + 's?';
    return new RegExp('(?<![\\p{L}-])' + pre + end + '(?![\\p{L}-])', 'giu');
  }
  const TERM_RX = Object.keys(TERMS).map(t => [t, termRx(t)]);
  /** Noms courants qui ressemblent à un verbe de la liste (ex. « beurre », « farine ») : ignorés. */
  const NOT_TERM = /^(beurres?|farines?|glaces?|poches?|nappes?)$/i;

  /** Repère les mots de cuisine dans un texte : liste triée de [début, fin, mot]. */
  function findTerms(text) {
    const all = [];
    for (const [t, rx] of TERM_RX) for (const m of String(text).matchAll(rx)) if (!NOT_TERM.test(m[0])) all.push([m.index, m.index + m[0].length, t, m[0].toLowerCase() === t.toLowerCase() ? 0 : 1]);
    all.sort((a, b) => a[0] - b[0] || b[1] - a[1] || a[3] - b[3]);
    const out = [];
    for (const x of all) if (!out.length || x[0] >= out[out.length - 1][1]) out.push(x);
    return out;
  }

  /**
   * Texte d'une étape en HTML : mesures et températures en <b class="q">, durées en <b class="dur">.
   * Températures converties : °F pour sys 'us', °C sinon (arrondi à 5).
   */
  const STEP_RX = /(\d+(?:[.,]\d+)?(?:\s*(?:à|-)\s*\d+(?:[.,]\d+)?)?)\s*(°\s*[CF]\b|°|degrés?(?:\s*[CF]\b)?|h(?:eures?)?(?:\s*\d+(?:\s*min(?:utes?)?)?)?|min(?:utes?)?|secondes?|sec|kg|mg|g|grammes?|cl|ml|dl|l|litres?|c\.\s*à\s*(?:soupe|café)|cuill(?:ères?|\.)\s*à\s*(?:soupe|café)|cm|mm|pincées?|tasses?|oz|lb)(?![\p{L}\d])/giu;
  function stepHtml(text, sys) {
    const e = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const t = s => { let o = '', p = 0; for (const [a, b, w] of findTerms(s)) { o += e(s.slice(p, a)) + `<button class="mot" data-a="mot" data-v="${e(w)}">${e(s.slice(a, b))}</button>`; p = b; } return o + e(s.slice(p)); };
    let out = '', last = 0;
    for (const m of String(text).matchAll(STEP_RX)) {
      const [all, num, unit] = m, u = unit.toLowerCase();
      out += t(text.slice(last, m.index)); last = m.index + all.length;
      if (/^(°|degr)/.test(u)) {
        const from = /f$/.test(u) ? 'F' : 'C', to = sys === 'us' ? 'F' : 'C';
        const conv = x => { const v = parseFloat(x.replace(',', '.')); const r = from === to ? v : to === 'F' ? v * 9 / 5 + 32 : (v - 32) * 5 / 9; return from === to ? x : String(Math.round(r / 5) * 5); };
        out += `<b class="q">${e(num.replace(/\d+(?:[.,]\d+)?/g, conv))} °${to}</b>`;
      } else out += `<b class="${/^(h|min|sec)/.test(u) ? 'dur' : 'q'}">${e(all)}</b>`;
    }
    return out + t(String(text).slice(last));
  }

  /** E11 : première durée d'une étape, en secondes (0 si aucune ou moins de 30 s). « 10 à 15 min » : la plus petite. */
  function stepTime(text) {
    for (const [, num, unit] of String(text).matchAll(STEP_RX)) {
      const u = unit.toLowerCase(), n = parseFloat(num.replace(',', '.'));
      const sec = /^h/.test(u) ? n * 3600 + (parseInt(u.replace(/^\D+/, '')) || 0) * 60 : /^min/.test(u) ? n * 60 : /^sec/.test(u) ? n : -1;
      if (sec >= 0) return sec < 30 ? 0 : Math.round(sec);  // moins de 30 s : pas de minuteur (Gaël 2026-12-16)
    }
    return 0;
  }

  /** Durée lisible : « 1 h 30 », « 10 min », « 45 s ». */
  function timeLabel(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h ? `${h} h${m ? ' ' + String(m).padStart(2, '0') : ''}` : m ? `${m} min${s ? ' ' + s + ' s' : ''}` : `${s} s`;
  }

  /** Affichage du minuteur : « 9:58 », « 1:02:03 » ; dépassé : « +0:42 ». */
  function clock(sec) {
    const a = Math.abs(sec), h = Math.floor(a / 3600), m = Math.floor(a % 3600 / 60), s = String(a % 60).padStart(2, '0');
    return (sec < 0 ? '+' : '') + (h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`);
  }

  /** Tous les tags, triés. */
  function allTags(recipes) {
    return [...new Set(recipes.flatMap(r => r.tags))].sort((a, b) => a.localeCompare(b, 'fr'));
  }

  /** Tags fournis avec l'app (CSC 5.4, décision Gaël 2026-12-11). */
  const DEFAULT_TAGS = ['four', 'air-fryer', 'rapide', 'sans cuisson'];

  /**
   * Réponse JSON de l'IA (import) -> brouillon de recette.
   * ai : { title, summary, portions, ingredients[], steps[], nutrition, nutrition_estimee, comments, tags[], folder }
   * folders : liste des dossiers pour retrouver le dossier suggéré par son chemin.
   * source : lien d'origine, ajouté aux commentaires.
   */
  function fromAi(ai, folders = [], source = '') {
    const r = emptyRecipe(), str = v => (typeof v === 'string' ? v.trim() : '');
    const arr = v => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
    ai = ai && typeof ai === 'object' ? ai : {};
    r.title = str(ai.title);
    r.summary = str(ai.summary);
    // Portions absentes : 0, l'app les demande à la relecture (CSC 5.3).
    r.portions = r.view = +ai.portions > 0 ? clampPortions(+ai.portions) : 0;
    r.ing = arr(ai.ingredients).map(parseIngredient);
    r.steps = arr(ai.steps).map(s => s.replace(/^\d+[.)]\s*/, ''));
    r.nutri = str(ai.nutrition);
    r.nutriEst = !!r.nutri && ai.nutrition_estimee === true;  // E21
    r.tags = [...new Set(arr(ai.tags).map(t => t.toLowerCase()))];
    const want = str(ai.folder).toLowerCase();
    const f = want && folders.find(x => folderPath(folders, x.id).toLowerCase() === want);
    r.folder = f ? f.id : '';
    const src = /^https?:\/\//.test(source) ? 'Source : ' + source : '';
    r.comments = [str(ai.comments), src].filter(Boolean).join('\n\n');
    return r;
  }

  /**
   * Texte extrait d'un PDF -> texte allégé pour l'IA (CSC 5.1).
   * Retire : lignes vides, liens, numéros de page, lignes répétées 3 fois ou plus (en-têtes, pieds de page, pubs).
   * Une ligne répétée courte qui commence par un chiffre (quantité, ex. « 1 ») est gardée.
   */
  function cleanPdfText(text) {
    const lines = String(text || '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const count = new Map();
    lines.forEach(l => count.set(l, (count.get(l) || 0) + 1));
    const rep = l => count.get(l) >= 3 && !(/^\d/.test(l) && l.length < 30);
    return lines.filter(l => !rep(l) && !/^https?:\/\//.test(l) && !/^\d+ ?\/ ?\d+$/.test(l)).join('\n');
  }

  /**
   * Renomme un tag dans les recettes (to vide = suppression). Fusionne si le nouveau nom existe déjà.
   * @returns {object[]} copies des recettes modifiées seulement
   */
  function renameTag(recipes, from, to) {
    to = String(to || '').trim().toLowerCase();
    return recipes.filter(r => r.tags.includes(from)).map(r => {
      const tags = r.tags.flatMap(t => (t === from ? (to ? [to] : []) : [t]));
      return Object.assign({}, r, { tags: [...new Set(tags)] });
    });
  }

  /**
   * Nom du fichier PDF : « Recette - <titre>.pdf » (décision Gaël 2026-12-14).
   * Titre gardé tel quel (espaces, accents) ; seuls les caractères interdits dans un nom de fichier sont retirés.
   */
  function pdfName(title) {
    const t = String(title || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() || 'Sans titre';
    return 'Recette - ' + t + '.pdf';
  }

  /** Titre de la section nutrition ; « estimées » si calculées par l'IA (CSC 5.6). */
  function nutriTitle(r) {
    return r.nutriEst ? 'Valeurs nutritionnelles (estimées, par portion)' : 'Valeurs nutritionnelles (par portion)';
  }

  /** Copie de la recette sans les sections masquées dans les Réglages (export, CSC 5.8). */
  function visibleCopy(r, hidden = {}) {
    const c = Object.assign({}, r);
    if (hidden.summary) c.summary = '';
    if (hidden.ing) c.ing = [];
    if (hidden.steps) c.steps = [];
    if (hidden.nutri) c.nutri = '';
    if (hidden.comments) c.comments = '';
    return c;
  }

  /** Noms des sections masquées (avertissement avant export). */
  function hiddenNames(hidden = {}) {
    return SECTIONS.filter(([k]) => hidden[k]).map(([, l]) => l.split(' (')[0]);
  }

  /* ---------- Sauvegarde complète (CSC 6) ---------- */

  const BACKUP_TAG = '<!-- sauvegarde Recettes v1 -->';
  const SEP = '\n<!-- recette -->\n';

  /**
   * Collection entière -> un fichier Markdown.
   * En tête : bloc JSON (dossiers, tags, couleurs, photos en data URL). Ensuite : une recette par bloc.
   */
  function makeBackup(meta, recipes, photos = {}) {
    const head = { folders: meta.folders || [], tags: meta.tags || [], tagColors: meta.tagColors || {}, photos };
    return [BACKUP_TAG + '\n\n```json\n' + JSON.stringify(head) + '\n```\n',
      ...recipes.map(r => toMarkdown(r, { meta: true }))].join(SEP);
  }

  /** Fichier -> { meta, recipes, photos }, ou null si ce n'est pas une sauvegarde complète. */
  function readBackup(text) {
    text = String(text).replace(/\r\n/g, '\n');
    if (!text.startsWith(BACKUP_TAG)) return null;
    const parts = text.split(SEP);
    const m = parts[0].match(/```json\n([\s\S]*?)\n```/);
    const head = m ? JSON.parse(m[1]) : {};
    const recipes = parts.slice(1).filter(p => p.trim()).map(p => { const r = fromMarkdown(p); r.id = r.id || uid(); return r; });
    return { meta: { folders: head.folders || [], tags: head.tags || [], tagColors: head.tagColors || {} }, recipes, photos: head.photos || {} };
  }

  /**
   * Vrai si le texte est une sauvegarde ou une recette au format de l'app (en-tête avec « dossier » et « portions »).
   * Sinon (Markdown d'une autre app), le texte part à l'IA comme un PDF.
   */
  function isAppMarkdown(text) {
    text = String(text).replace(/\r\n/g, '\n');
    if (text.startsWith(BACKUP_TAG)) return true;
    const fm = text.match(/^---\n([\s\S]*?)\n---/);
    return !!fm && /^dossier:/m.test(fm[1]) && /^portions:/m.test(fm[1]);
  }

  const sameTitle = (a, b) => a.title.trim().toLowerCase() === b.title.trim().toLowerCase();

  /** Recettes importées dont le titre existe déjà : [{ inc, old }]. */
  function duplicates(existing, incoming) {
    return incoming.map(inc => ({ inc, old: existing.find(o => inc.title && sameTitle(o, inc)) })).filter(d => d.old);
  }

  /**
   * Fusion (CSC 6). choice[id importé] : 'both' | 'replace' | 'skip' (défaut 'skip').
   * Dossiers ajoutés s'ils manquent (même id), tags réunis, couleurs existantes gardées.
   * @returns { meta, save: recettes à écrire }
   */
  function mergeBackup(meta, existing, data, choice = {}) {
    const m = JSON.parse(JSON.stringify(meta));
    for (const f of data.meta.folders) if (!m.folders.some(x => x.id === f.id)) m.folders.push(f);
    m.tags = [...new Set([...m.tags, ...data.meta.tags])];
    m.tagColors = Object.assign({}, data.meta.tagColors, m.tagColors);
    const ids = new Set(existing.map(r => r.id)), save = [];
    for (const inc of data.recipes) {
      const old = existing.find(o => inc.title && sameTitle(o, inc));
      const c = old ? (choice[inc.id] || 'skip') : 'both';
      if (c === 'skip') continue;
      const r = Object.assign({}, inc);
      if (c === 'replace') r.id = old.id;
      else if (ids.has(r.id)) r.id = uid();
      ids.add(r.id); save.push(r);
    }
    return { meta: m, save };
  }

  /** Corbeille : ids supprimés depuis plus de `days` jours (dates AAAA-MM-JJ). */
  function trashExpired(trash, today, days = 30) {
    const t = Date.parse(today);
    return Object.keys(trash).filter(id => (t - Date.parse(trash[id].deleted)) / 864e5 > days);
  }

  /** Fichier de corbeille : date de suppression en 1re ligne, puis la recette. */
  function trashFile(md, date) { return '<!-- supprimé : ' + date + ' -->\n' + md; }
  function readTrashFile(txt) {
    const m = /^<!-- supprimé : (\d{4}-\d\d-\d\d) -->\n/.exec(txt);
    return m ? { deleted: m[1], md: txt.slice(m[0].length) } : { deleted: '1970-01-01', md: txt };
  }

  /** JSON dans une réponse d'IA (ignore ```json et le texte autour). */
  function parseAiJson(txt) {
    const s = String(txt).replace(/```(json)?/g, '');
    const a = s.search(/[[{]/), b = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if (a < 0 || b < a) throw Object.assign(new Error('pas de JSON'), { code: 'invalid_json' });
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { throw Object.assign(e, { code: 'invalid_json' }); }
  }

  /** Message clair pour une erreur de l'API Gemini (status HTTP + corps JSON de Google). */
  function geminiError(status, body) {
    const e = (body && body.error) || {}, msg = String(e.message || ''),
      reason = ((e.details || []).find(d => d.reason) || {}).reason || '';
    const why = [
      [/denied access/i, 'Google a bloqué le projet de cette clé. Créez une clé dans un nouveau projet sur aistudio.google.com/apikey.'],
      [/leaked/i, 'Clé signalée comme publiée : créez-en une nouvelle sur aistudio.google.com/apikey.'],
      [/REFERRER|IP_ADDRESS|ANDROID|IOS/, 'Clé limitée à d\'autres sites ou appareils : retirez la restriction de la clé, ou ajoutez ce site.'],
      [/API_KEY_SERVICE_BLOCKED/, 'Clé limitée à d\'autres services : autorisez « Generative Language API » pour cette clé.'],
      [/SERVICE_DISABLED|has not been used|is disabled/i, 'API Gemini non activée : activez « Generative Language API » dans le projet de la clé.'],
      [/API_KEY_INVALID|API key not valid/i, 'Clé IA invalide : recopiez-la depuis aistudio.google.com/apikey.'],
      [/location is not supported/i, 'Gemini n\'est pas disponible dans votre pays.']
    ].find(([re]) => re.test(reason + ' ' + msg));
    if (why) return why[1];
    if (status === 503 || status === 500) return 'Gemini est surchargé (problème chez Google, pas votre clé) : réessayez dans quelques minutes.';
    if (status === 429) return 'Trop de demandes : réessayez plus tard.';
    if (status === 404) return 'Modèle Gemini introuvable.';
    return 'Gemini a refusé la demande (' + status + ')' + (msg ? ' : ' + msg : '.');
  }

  /** Texte collé allégé pour l'IA : espaces réduits, lignes vides et doublons retirés, coupé à max caractères. */
  function aiText(txt, max = 30000) {
    const seen = new Set();
    return String(txt || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim())
      .filter(l => l && !seen.has(l) && seen.add(l)).join('\n').slice(0, max);
  }

  /** Base64 d'un texte UTF-8 (pour l'API GitHub), et l'inverse. */
  function b64(str) { const b = new TextEncoder().encode(str); let s = ''; b.forEach(x => s += String.fromCharCode(x)); return btoa(s); }
  function unb64(s) { return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0))); }

  /** Identifiant court unique. */
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  const api = { UNITS, parseIngredient, readNumber, displayQty, scale, ingLine, unscalable, unknownUnit, toCheck, fmtNum, fmtFrac,
    SECTIONS, emptyRecipe, toMarkdown, fromMarkdown, toText, clampPortions,
    folderPath, descendants, inFolder, allTags, uid, DEFAULT_TAGS, fromAi, renameTag, pdfName, cleanPdfText,
    folderDeletePlan, hasTags, normUrl, stepHtml, stepTime, timeLabel, clock, TERMS, findTerms, nutriTitle, visibleCopy, hiddenNames, makeBackup, readBackup, isAppMarkdown, duplicates, mergeBackup,
    trashExpired, trashFile, readTrashFile, parseAiJson, geminiError, aiText, b64, unb64 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Core = api;
})(this);

/* MOBIUS — fonctions communes (extraites des pages) */
window.verifyPwd = async function (client, table, id, typed, stored) {
  if (typed == null) return false;
  try {
    const { data, error } = await client.rpc('check_item_pwd', { p_table: table, p_id: String(id), p_pwd: String(typed) });
    if (!error) return data === true;
    const msg = String(error.message || '');
    if (/too_many_attempts/.test(msg)) { alert('Trop de tentatives incorrectes. Réessayez dans quelques minutes.'); return false; }
    const missing = error.code === 'PGRST202' || error.code === '42883' || /could not find the function|does not exist/i.test(msg);
    if (!missing) { console.warn('check_item_pwd :', msg); return false; }
  } catch (e) { console.warn('check_item_pwd :', e); return false; }
  // fonction SQL pas encore installée : ancien mode (mot de passe encore en clair dans la colonne)
  return stored != null && !/^\$2[abxy]\$|^pbkdf2\$|^locked$/.test(String(stored)) && String(typed) === String(stored);
};

function dlBlob(blob, name) {
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob); a.download = name; a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        }

function slug(s, fallback = 'carte') {
            const r = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
            return r || fallback;
        }

function sqlIdent(s, fallback) { const r = slug(s, fallback); return /^\d/.test(r) ? 'c_' + r : r; }

function xmlEsc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

const FIELD_TYPES = { line: 'Texte court', text: 'Zone textuelle', number: 'Numérique', bool: 'Booléen (oui/non)', date: 'Date' };

const DEFAULT_FIELDS = () => [
            { id: 'f_firstname', key: 'firstname', label: 'Prénom', type: 'line' },
            { id: 'f_lastname', key: 'lastname', label: 'Nom', type: 'line' },
            { id: 'f_nickname', key: 'nickname', label: 'Surnom', type: 'line' },
            { id: 'f_birthdate', key: 'birthdate', label: 'Date de naissance', type: 'date' },
            { id: 'f_location', key: 'location', label: 'Lieu de résidence', type: 'line' }
        ];

function cardFields(c) { return Array.isArray(c.fields) ? c.fields : DEFAULT_FIELDS(); }

function fieldVal(node, f) { return f.key ? node[f.key] : (node.custom || {})[f.id]; }

const treeAsk = async (title, placeholder, value = '', type = 'text') => {
        const r = await dlg({ title, input: { placeholder, value, type }, row: true, buttons: [{ label: 'Annuler', value: null }, { label: 'OK', value: true, primary: true }] });
        return r && r.value ? r.text.trim() : null;
    };

const treeConfirm = async (message) => !!(await dlg({ title: 'Confirmation', message, row: true, buttons: [{ label: 'Annuler', value: false }, { label: 'Confirmer', value: true, primary: true }] }))?.value;

async function askJsonFormat(fileName, isMap) {
        const r = await dlg({
            title: `Importer « ${fileName} »`,
            message: 'Que faire de ce fichier JSON ?' + (isMap ? '' : '\n(Il ne contient pas de carte Mobius : conversion en carte impossible.)'),
            buttons: [
                { label: 'Convertir en carte (map)', value: 'map', primary: true, disabled: !isMap },
                { label: 'Préserver en JSON', value: 'json' },
                { label: 'Convertir en texte (.txt)', value: 'txt' },
                { label: 'Ignorer ce fichier', value: 'skip' }
            ]
        });
        return r ? r.value : 'skip';
    }

const newItemId = () => 'id_' + Date.now() + Math.random().toString(36).slice(2, 7);

const MAX_TEXT_CHARS = 2000000;

function detectBinaryKind(bytes) {
        const sig = (...b) => b.every((v, i) => bytes[i] === v);
        if (sig(0x89, 0x50, 0x4E, 0x47)) return 'une image PNG';
        if (sig(0xFF, 0xD8, 0xFF)) return 'une image JPEG';
        if (sig(0x47, 0x49, 0x46, 0x38)) return 'une image GIF';
        if (sig(0x52, 0x49, 0x46, 0x46)) return 'un fichier RIFF (image WebP / audio / vidéo)';
        if (sig(0x25, 0x50, 0x44, 0x46)) return 'un PDF (renommé)';
        if (sig(0x50, 0x4B, 0x03, 0x04)) return 'une archive ZIP (ex. fichier Pages ou Word)';
        if (sig(0xD0, 0xCF, 0x11, 0xE0)) return 'un ancien document Office (.doc)';
        const head = bytes.subarray(0, 8192);
        if (head[0] === 0xFF && head[1] === 0xFE || head[0] === 0xFE && head[1] === 0xFF) return null; // UTF-16 avec BOM
        let ctrl = 0;
        for (const v of head) { if (v === 0) return 'des données binaires'; if (v < 9 || (v > 13 && v < 32)) ctrl++; }
        return head.length && ctrl / head.length > 0.02 ? 'des données binaires' : null;
    }

function decodeTextBytes(bytes) {
        if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
        if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
        try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
        catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
    }

const KEEP_DOT = /^(com|fr|org|net|io|html?|js|css|txt|pdf|docx?|json|md|png|jpe?g|gif|svg|mobius|mobpro|fountain|pages?|xml|csv|zip|be|de|uk|eu|us|ca|ch)$/;

function fixPdfLigatures(text) {
        let n = 0;
        const bump = (r) => (...a) => { n++; return r(...a); };
        text = text.replace(/⦁/g, '•');
        text = text.replace(/(?<=\p{L})%(?=\p{L})/gu, bump(() => 'ti'));
        text = text.replace(/(?<=\p{Ll})5(?=\p{Ll})/gu, bump(() => 'ti'));
        text = text.replace(/(?<=\p{Ll}{2})=(?=\p{Ll}{2})/gu, bump(() => 'tt'));
        text = text.replace(/(\p{Ll}{2,})\.(\p{Ll}+)/gu, (m, a, b) => KEEP_DOT.test(b) ? m : (n++, a + 'tt' + b));
        return { text, fixes: n };
    }

function buildTables(entries) {
            const usedT = new Set();
            return entries.map(({ card: c, fieldIds }) => {
                let tn = sqlIdent(c.name, 'carte'), base = tn, i = 2;
                while (usedT.has(tn)) tn = base + '_' + i++;
                usedT.add(tn);
                const usedC = new Set(['id']);
                const cols = cardFields(c).filter(f => !fieldIds || fieldIds.has(f.id)).map(f => {
                    let n = sqlIdent(f.label, 'champ'), b = n, k = 2;
                    while (usedC.has(n)) n = b + '_' + k++;
                    usedC.add(n);
                    return { name: n, label: f.label, type: f.type, f };
                });
                const rows = (c.nodes || []).map(node => ({
                    id: node.id, x: node.x, y: node.y,
                    vals: cols.map(col => {
                        const v = fieldVal(node, col.f);
                        if (col.type === 'bool') return v === true;
                        if (v === undefined || v === null || v === '') return null;
                        return col.type === 'number' ? Number(v) : String(v);
                    })
                }));
                return { name: tn, title: c.name || tn, cols, rows, card: c };
            });
        }

const csvCell = v => { const s = v === null || v === undefined ? '' : String(v); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

const sqlVal = v => v === null ? 'NULL' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? (isFinite(v) ? String(v) : 'NULL') : "'" + String(v).replace(/'/g, "''") + "'";

async function exportTable(format, entries, opts, cap) {
            const dl = (b, n) => cap ? (cap.blob = b, cap.name = n) : dlBlob(b, n);
            const cards = entries.map(e => e.card);
            const tables = buildTables(entries);
            const base = cards.length > 1 ? slug((projectData && projectData.name) || 'projet', 'projet') : tables[0].name;
            if (format === 'json') {
                const out = { tables: tables.map(t => ({ table: t.name, title: t.title, relationTypes: (t.card && t.card.relationTypes) || [], links: (t.card && t.card.links) || [], columns: [{ name: 'id', label: 'id', type: 'text' }, ...t.cols.map(c => ({ name: c.name, label: c.label, type: c.type === 'line' ? 'text' : c.type }))], rows: t.rows.map(r => ({ id: r.id, _x: r.x, _y: r.y, ...Object.fromEntries(t.cols.map((c, i) => [c.name, r.vals[i]])) })) })) };
                dl(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), base + '.json');
            } else if (format === 'mql') {
                dl(new Blob([MT.emit(tables, { mobius: true, head: '-- MQL (Mobius Query Language) : SQL compatible + commandes de relations Mobius' })], { type: 'text/plain;charset=utf-8' }), base + '.mobql');
            } else if (format === 'sql') {
                const ty = { line: 'TEXT', text: 'TEXT', number: 'NUMERIC', bool: 'BOOLEAN', date: 'DATE' };
                const sql = ['-- Export Mobius : une carte = une table', ...tables.map(t =>
                    `\nCREATE TABLE "${t.name}" (\n  "id" TEXT PRIMARY KEY` + t.cols.map(c => `,\n  "${c.name}" ${ty[c.type]}`).join('') + `\n);` +
                    t.rows.map(r => `\nINSERT INTO "${t.name}" ("id"${t.cols.map(c => `, "${c.name}"`).join('')}) VALUES (${sqlVal(r.id)}${r.vals.map(v => ', ' + sqlVal(v)).join('')});`).join(''))].join('\n') + '\n';
                const relations = window.mobiusRelationSQL(tables.map(t => ({card:t.card,table:t.name})));
                dl(new Blob([sql + (relations ? '\n-- Relations avec clés étrangères\n' + relations + '\n' : '')], { type: 'application/sql' }), base + '.sql');
            } else if (format === 'csv') {
                const csv = t => '\ufeff' + [['id', ...t.cols.map(c => c.label)], ...t.rows.map(r => [r.id, ...r.vals])].map(row => row.map(csvCell).join(';')).join('\r\n');
                if (tables.length === 1) dl(new Blob([csv(tables[0])], { type: 'text/csv;charset=utf-8' }), base + '.csv');
                else {
                    const zip = new JSZip(); tables.forEach(t => zip.file(t.name + '.csv', csv(t)));
                    dl(await zip.generateAsync({ type: 'blob' }), base + '_csv.zip');
                }
            } else if (format === 'xlsx') {
                if (typeof XLSX === 'undefined') { showToast("Bibliothèque Excel non chargée."); return; }
                const wb = XLSX.utils.book_new(), used = new Set();
                tables.forEach(t => {
                    let sn = String(t.title).replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 28) || t.name, b = sn, k = 2;
                    while (used.has(sn.toLowerCase())) sn = b.slice(0, 26) + '_' + k++;
                    used.add(sn.toLowerCase());
                    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['id', ...t.cols.map(c => c.label)], ...t.rows.map(r => [r.id, ...r.vals.map(v => v === null ? '' : v)])]), sn);
                });
                dl(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), base + '.xlsx');
            }
            if (!cap) showToast(`Export ${format.toUpperCase()} terminé (${tables.length} table${tables.length > 1 ? 's' : ''}).`);
        }

const EX_FORMATS = {
            xlsx: { label: 'Excel', ext: '.xlsx', icon: 'file-spreadsheet', desc: "Classeur Excel natif : une feuille par carte, une colonne par champ de l'inspecteur, avec les nombres et les cases oui/non gardés comme tels.", use: "Idéal pour trier, filtrer, faire des calculs ou des graphiques dans Excel, LibreOffice ou Google Sheets." },
            csv:  { label: 'CSV', ext: '.csv', icon: 'file-text', desc: "Texte brut en UTF-8, séparateur « ; », une ligne d'en-tête avec le nom des champs. Un fichier par carte (regroupés dans un .zip s'il y en a plusieurs).", use: "Format universel pour importer dans une base de données, Notion, Airtable, Python/pandas ou n'importe quel tableur." },
            json: { label: 'JSON', ext: '.json', icon: 'braces', desc: "Fichier structuré : pour chaque carte, la description des colonnes (nom, type) puis les lignes sous forme d'objets typés (nombres, booléens, dates).", use: "Pensé pour les développeurs : API, scripts, applications web, échanges entre logiciels." },
            mql: { label: 'MQL', ext: '.mobql', icon: 'terminal', desc: "Format natif Mobius Query Language : tables, champs, personnes, positions, types de relations et liens (createLink / newLink).", use: "À importer et exécuter dans la console MQL de Mobius. Compatible avec les instructions SQL prises en charge par Mobius." },
            sql:  { label: 'SQL', ext: '.sql', icon: 'database', desc: "Script SQL standard : un CREATE TABLE par carte (colonnes typées TEXT, NUMERIC, BOOLEAN, DATE) suivi des INSERT de chaque personne.", use: "À exécuter tel quel dans PostgreSQL, SQLite, MySQL/MariaDB pour recréer vos cartes comme tables dans une vraie base." }
        };

let EX = null;

function exTreeHtml(items) {
            return (items || []).map(it => {
                const nm = escapeHtml(it.id === currentCard.id ? currentCard.name : it.name);
                if (it.type === 'folder') return `<div><div class="flex items-center gap-1.5 p-2 text-slate-400 font-semibold cursor-not-allowed" title="Dossier (non exportable)"><i data-lucide="folder" class="w-3.5 h-3.5 shrink-0"></i><span class="truncate">${nm}</span></div><div class="pl-3 ml-2 border-l border-slate-100 dark:border-slate-800 space-y-1">${exTreeHtml(it.children)}</div></div>`;
                if (it.type === 'card') {
                    const on = EX.sel.has(it.id);
                    return `<label class="flex items-center gap-2 p-2 rounded-xl cursor-pointer ${on ? 'bg-[#5246EE]/10 text-[#5246EE] font-semibold' : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'}"><input type="checkbox" data-act="card" data-id="${escapeHtml(it.id)}" ${on ? 'checked' : ''} class="w-4 h-4 accent-[#5246EE] shrink-0"><i data-lucide="sticky-note" class="w-3.5 h-3.5 shrink-0 text-indigo-500"></i><span class="truncate flex-1">${nm}</span>${it.id === currentCard.id ? '<span class="text-[9px] bg-indigo-50 dark:bg-indigo-950 text-indigo-500 px-1.5 py-0.5 rounded font-bold">ouverte</span>' : ''}</label>`;
                }
                return `<div class="flex items-center gap-1.5 p-2 text-slate-300 dark:text-slate-600 cursor-not-allowed" title="Non exportable en tabulation"><i data-lucide="file-text" class="w-3.5 h-3.5 shrink-0 ml-6"></i><span class="truncate">${nm}</span></div>`;
            }).join('');
        }

function renderExportPage() {
            if (!EX) return;
            let ov = document.getElementById('export-page');
            if (!ov) {
                ov = document.createElement('div');
                ov.id = 'export-page';
                ov.className = 'fixed inset-0 z-[90] bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex flex-col text-xs';
                ov.addEventListener('click', exportPageClick);
                document.body.appendChild(ov);
            }
            const sc = [...ov.querySelectorAll('[data-sc]')].map(e => e.scrollTop);
            const F = EX_FORMATS[EX.fmt];
            const selIds = [...EX.cards.keys()].filter(id => EX.sel.has(id));
            const tabs = Object.entries(EX_FORMATS).map(([k, f]) => `<button data-act="fmt" data-fmt="${k}" class="px-4 py-2 rounded-xl font-semibold flex items-center gap-2 transition ${k === EX.fmt ? 'bg-[#5246EE] text-white shadow' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'}"><i data-lucide="${f.icon}" class="w-4 h-4"></i>${f.label}</button>`).join('');
            const fields = selIds.length ? selIds.map(id => {
                const c = EX.cards.get(id), set = EX.fl[id];
                return `<div class="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                    <div class="flex items-center justify-between gap-2"><div class="font-bold truncate">${escapeHtml(id === currentCard.id ? currentCard.name : c.name)} <span class="font-normal text-slate-400">· ${set.size}/${cardFields(c).length} champs</span></div>
                    <div class="flex gap-3 text-[10px] shrink-0"><button data-act="fall" data-id="${escapeHtml(id)}" class="text-[#5246EE] hover:underline">Tout</button><button data-act="fnone" data-id="${escapeHtml(id)}" class="text-slate-400 hover:underline">Aucun</button></div></div>
                    <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-1.5">${cardFields(c).map(f => `<label class="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 cursor-pointer"><input type="checkbox" data-act="field" data-id="${escapeHtml(id)}" data-fid="${f.id}" ${set.has(f.id) ? 'checked' : ''} class="w-4 h-4 accent-[#5246EE] shrink-0"><span class="truncate">${escapeHtml(f.label)}</span><span class="text-[9px] text-slate-400 ml-auto shrink-0">${FIELD_TYPES[f.type]}</span></label>`).join('') || '<span class="text-slate-400">Cette carte n\'a plus aucun champ (seule la colonne id sera exportée).</span>'}</div></div>`;
            }).join('') : '<div class="text-center text-slate-400 py-10">Coche au moins une carte à gauche.</div>';
            const nRows = selIds.reduce((n, id) => n + (EX.cards.get(id).nodes || []).length, 0);
            ov.innerHTML = `
                <div class="flex items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-slate-800">
                    <div class="flex items-center gap-2 font-bold text-sm"><i data-lucide="table" class="w-4 h-4 text-emerald-500"></i> Exporter en tabulation</div>
                    <button data-act="close" class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-800" aria-label="Fermer"><i data-lucide="x" class="w-4 h-4 pointer-events-none"></i></button>
                </div>
                <div class="px-5 pt-4 flex flex-wrap gap-2">${tabs}</div>
                <div class="flex-1 min-h-0 flex flex-col md:flex-row gap-4 p-5">
                    <aside class="md:w-72 shrink-0 max-h-48 md:max-h-none flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 min-h-0">
                        <div class="flex items-center justify-between px-3 py-2.5 border-b border-slate-100 dark:border-slate-800"><span class="font-bold uppercase tracking-wider text-[10px] text-slate-500">${EX.hasProject ? 'Cartes du projet' : 'Carte'}</span>${EX.hasProject ? '<span class="flex gap-3 text-[10px]"><button data-act="cards-all" class="text-[#5246EE] hover:underline">Tout</button><button data-act="cards-none" class="text-slate-400 hover:underline">Aucune</button></span>' : ''}</div>
                        <div data-sc class="flex-1 overflow-y-auto p-2 space-y-1">${exTreeHtml(EX.tree)}</div>
                    </aside>
                    <section data-sc class="flex-1 min-w-0 overflow-y-auto space-y-4">
                        <div class="rounded-2xl bg-slate-50 dark:bg-slate-900 p-4 space-y-1.5">
                            <div class="font-bold text-sm flex items-center gap-2"><i data-lucide="${F.icon}" class="w-4 h-4 text-[#5246EE]"></i> ${F.label} <span class="text-slate-400 font-normal">${F.ext}</span></div>
                            <p class="text-slate-600 dark:text-slate-300">${F.desc}</p>
                            <p class="text-slate-500"><span class="font-semibold">Utilité :</span> ${F.use}</p>
                        </div>
                        <div class="font-bold uppercase tracking-wider text-[10px] text-slate-500">Champs à enregistrer</div>
                        ${fields}
                    </section>
                </div>
                <div class="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                    <span class="text-slate-400">${selIds.length} carte${selIds.length > 1 ? 's' : ''} · ${nRows} ligne${nRows > 1 ? 's' : ''}<span id="ex-size">${exSizeText()}</span></span>
                    <button data-act="go" ${selIds.length ? '' : 'disabled'} class="px-5 py-2.5 rounded-xl bg-[#5246EE] hover:bg-[#4538d8] disabled:opacity-40 text-white font-semibold flex items-center gap-2"><i data-lucide="download" class="w-4 h-4"></i> Télécharger ${F.ext}</button>
                </div>`;
            [...ov.querySelectorAll('[data-sc]')].forEach((e, i) => { if (sc[i]) e.scrollTop = sc[i]; });
        exSizeUpdate();
            lucide.createIcons();
        }

const exFmtSize = b => b < 1024 ? `${b} octets` : b < 1048576 ? `${(b / 1024).toFixed(1).replace('.', ',')} Ko` : `${(b / 1048576).toFixed(2).replace('.', ',')} Mo`;

const exSz = { key: '', text: '', timer: null };

const exSizeKey = () => EX.fmt + '|' + [...EX.cards.keys()].filter(id => EX.sel.has(id)).map(id => id + ':' + [...(EX.fl[id] || [])].join(',')).join(';');

function exSizeText() { if (!EX || ![...EX.cards.keys()].some(id => EX.sel.has(id))) return ''; return exSizeKey() === exSz.key ? exSz.text : ' · calcul…'; }

function exSizeUpdate() {
            if (!EX || exSizeKey() === exSz.key) return;
            const key = exSizeKey(); clearTimeout(exSz.timer);
            exSz.timer = setTimeout(async () => {
                if (!EX || exSizeKey() !== key) return;
                const entries = [...EX.cards.keys()].filter(id => EX.sel.has(id)).map(id => ({ card: EX.cards.get(id), fieldIds: EX.fl[id] }));
                let text = '';
                if (entries.length) { const cap = {}; try { await exportTable(EX.fmt, entries, EX.project, cap); if (cap.blob) text = ' · ' + exFmtSize(cap.blob.size); } catch (e) { text = ''; } }
                if (!EX || exSizeKey() !== key) return;
                exSz.key = key; exSz.text = text;
                const el = document.getElementById('ex-size'); if (el) el.textContent = text;
            }, 120);
        }

function closeExportPage() { const ov = document.getElementById('export-page'); if (ov) ov.remove(); EX = null; }

function exportPageClick(e) {
            const t = e.target.closest('[data-act]'); if (!t || !EX) return;
            const a = t.dataset.act, id = t.dataset.id;
            if (a === 'close') { closeExportPage(); return; }
            if (a === 'go') { exportFromPage(); return; }
            if (a === 'fmt') EX.fmt = t.dataset.fmt;
            else if (a === 'card') { if (t.checked) EX.sel.add(id); else EX.sel.delete(id); }
            else if (a === 'cards-all') EX.sel = new Set(EX.cards.keys());
            else if (a === 'cards-none') EX.sel = new Set();
            else if (a === 'field') { if (t.checked) EX.fl[id].add(t.dataset.fid); else EX.fl[id].delete(t.dataset.fid); }
            else if (a === 'fall') EX.fl[id] = new Set(cardFields(EX.cards.get(id)).map(f => f.id));
            else if (a === 'fnone') EX.fl[id] = new Set();
            renderExportPage();
        }

async function exportFromPage() {
            const entries = [...EX.cards.keys()].filter(id => EX.sel.has(id)).map(id => ({ card: EX.cards.get(id), fieldIds: EX.fl[id] }));
            if (!entries.length) return;
            await exportTable(EX.fmt, entries);
        }

window.mobiusRelationSQL = function(cardTables) {
 const qi = s => '"'+String(s).replace(/"/g,'""')+'"';
 const lit = v => v == null ? 'NULL' : "'"+String(v).replace(/'/g,"''")+"'";
 const entries = cardTables.filter(x=>x.card && x.table);
 const byId = new Map(entries.map(x=>[String(x.card.id),x]));
 const ids = new Map(entries.map(x=>[String(x.card.id),new Set((x.card.nodes||[]).map(n=>String(n.id)))]));
 const groups = new Map(), seen = new Set();
 const add = (a,an,b,bn,kind,rel,directed) => {
   a=String(a);b=String(b);an=String(an);bn=String(bn);
   if(!byId.has(a)||!byId.has(b)||!ids.get(a).has(an)||!ids.get(b).has(bn))return;
   // Canonical ordering for symmetric cross-links; preserve direction on internal links.
   if(a!==b && a>b){[a,b]=[b,a];[an,bn]=[bn,an];}
   const key=[a,b].join('|'), edge=[a,an,b,bn,kind,rel,directed].join('\u001f');
   if(seen.has(edge))return;seen.add(edge);
   if(!groups.has(key))groups.set(key,{a,b,edges:[]});
   groups.get(key).edges.push({an,bn,kind,rel,directed});
 };
 for(const {card} of entries){
   for(const n of card.nodes||[])for(const l of n.crossLinks||[])add(card.id,n.id,l.cardId,l.nodeId,'interLink','',false);
   for(const l of card.links||[]){
     const rt=(card.relationTypes||[]).find(t=>String(t.id)===String(l.relationTypeId));
     add(card.id,l.sourceId,card.id,l.targetId,'link',rt?.name||'',!!l.directed);
   }
 }
 const used = new Set(entries.map(x=>x.table));const out=[];
 for(const {a,b,edges} of groups.values()){
   const left=byId.get(a).table,right=byId.get(b).table;
   let base=('mobius_links_'+left+(a===b?'_internal':'_'+right)).replace(/[^a-zA-Z0-9_]/g,'_');
   let table=base,i=2;while(used.has(table))table=base+'_'+i++;used.add(table);
   out.push('-- Relations Mobius : '+left+' ↔ '+right);
   out.push('CREATE TABLE '+qi(table)+' (\n  "source_id" TEXT NOT NULL,\n  "target_id" TEXT NOT NULL,\n  "relation_type" TEXT NOT NULL,\n  "relation_name" TEXT,\n  "directed" BOOLEAN NOT NULL,\n  FOREIGN KEY ("source_id") REFERENCES '+qi(left)+'("id"),\n  FOREIGN KEY ("target_id") REFERENCES '+qi(right)+'("id")\n);');
   for(const e of edges)out.push('INSERT INTO '+qi(table)+' ("source_id", "target_id", "relation_type", "relation_name", "directed") VALUES ('+[lit(e.an),lit(e.bn),lit(e.kind),lit(e.rel),e.directed?'TRUE':'FALSE'].join(', ')+');');
 }
 return out.join('\n');
};

const treeRight = { down: false, recent: false };

function treeSelBarUpdate() {
            let bar = document.getElementById('tree-selbar');
            if (!bar) {
                const host = document.getElementById('tree-sidebar-content');
                if (!host || !host.parentNode) return;
                bar = document.createElement('div');
                bar.id = 'tree-selbar';
                bar.style.cssText = 'display:none;align-items:center;gap:6px;padding:6px 10px;margin:0 0 6px;border-radius:12px;background:rgba(82,70,238,.10);border:1.5px solid #5246EE;font-size:11px;flex-wrap:wrap';
                const b = 'display:inline-flex;align-items:center;gap:4px;padding:5px 9px;border-radius:9px;font-weight:600;cursor:pointer;border:0;font-size:11px';
                bar.innerHTML = '<span data-n style="flex:1;font-weight:700;color:#5246EE;min-width:70px"></span>'
                    + '<button type="button" data-sb="centralize" style="' + b + ';background:#7c3aed;color:#fff" title="Créer une centrale avec ces cartes"><i data-lucide="git-merge" class="w-3.5 h-3.5"></i> Centrale</button>'
                    + '<button type="button" data-sb="delete" style="' + b + ';background:#f43f5e;color:#fff" title="Supprimer la sélection (Retour arrière)"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Supprimer</button>'
                    + '<button type="button" data-sb="clear" style="' + b + ';background:transparent;color:#64748b" title="Désélectionner (Échap)"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>';
                host.parentNode.insertBefore(bar, host);
                bar.addEventListener('mousedown', (e) => e.stopPropagation());
                bar.addEventListener('click', (e) => {
                    const btn = e.target.closest('[data-sb]'); if (!btn) return;
                    const a = btn.dataset.sb;
                    if (a === 'centralize') { treeMenuAction('centralize'); }
                    else if (a === 'delete') { treeDeleteMany([...treeMulti]); }
                    else { treeMulti.clear(); treeMultiPaint(); }
                });
                try { lucide.createIcons(); } catch (_) {}
            }
            const n = treeTopLevel([...treeMulti]).length, nc = treeSelCards().length;
            bar.style.display = n ? 'flex' : 'none';
            bar.querySelector('[data-n]').textContent = n + (n > 1 ? ' sélectionnés' : ' sélectionné');
            bar.querySelector('[data-sb="centralize"]').style.display = (nc > 1 && treeSelAllowsCentral()) ? 'inline-flex' : 'none';
        }

function setupTreeMarquee(c) {
            const box = document.createElement('div');
            box.style.cssText = 'position:fixed;z-index:55;pointer-events:none;display:none;border:1.5px solid #5246EE;background:rgba(82,70,238,.14);border-radius:6px';
            document.body.appendChild(box);
            let st = null, raf = 0, px = 0, py = 0, mqEnd = 0;
            c.addEventListener('click', (e) => { if (Date.now() - mqEnd < 400) { e.stopPropagation(); e.stopImmediatePropagation(); } }, true);
            const endMq = () => { cancelAnimationFrame(raf); box.style.display = 'none'; st = null; treeRight.down = false; document.body.style.removeProperty('-webkit-user-select'); document.body.style.removeProperty('user-select'); };
            const update = () => {
                if (!st || !st.moved) return;
                const cr = c.getBoundingClientRect();
                const ay = st.y - (c.scrollTop - st.sy);
                const l = Math.max(cr.left, Math.min(st.x, px)), r = Math.min(cr.right, Math.max(st.x, px));
                const t = Math.max(cr.top, Math.min(ay, py)), b = Math.min(cr.bottom, Math.max(ay, py));
                box.style.display = 'block';
                box.style.left = l + 'px'; box.style.top = t + 'px';
                box.style.width = Math.max(0, r - l) + 'px'; box.style.height = Math.max(0, b - t) + 'px';
                treeMulti.clear(); st.base.forEach(i => treeMulti.add(i));
                c.querySelectorAll('.tree-row').forEach(row => {
                    const q = row.getBoundingClientRect();
                    if (!q.width || !q.height) return;
                    if (q.right > l && q.left < r && q.bottom > t && q.top < b) treeMulti.add(row.dataset.id);
                });
                treeMultiPaint();
            };
            const tick = () => {
                if (!st) return;
                if (st.moved) {
                    const cr = c.getBoundingClientRect();
                    if (py < cr.top + 28) c.scrollTop -= 14; else if (py > cr.bottom - 28) c.scrollTop += 14;
                    update();
                }
                raf = requestAnimationFrame(tick);
            };
            c.addEventListener('mousedown', (e) => {
                if (!canEdit()) return;
                const row = e.target.closest('.tree-row');
                const isRight = e.button === 2;
                const isLeft = e.button === 0 && (e.shiftKey || (!row && !e.target.closest('button, input, a, select, textarea')));
                if (!isRight && !isLeft) return;
                e.preventDefault();
                try { window.getSelection().removeAllRanges(); } catch (_) {}
                st = { btn: isRight ? 2 : 0, x: e.clientX, y: e.clientY, sy: c.scrollTop, moved: false, rowId: row ? row.dataset.id : null, base: (e.ctrlKey || e.metaKey || e.shiftKey) ? new Set(treeMulti) : new Set() };
                px = e.clientX; py = e.clientY; treeRight.down = true;
            });
            window.addEventListener('mousemove', (e) => {
                if (!st) return;
                if (st.btn === 0 && !(e.buttons & 1)) { endMq(); return; }
                px = e.clientX; py = e.clientY;
                if (!st.moved && Math.hypot(px - st.x, py - st.y) > 6) { st.moved = true; closeTreeMenu(); document.body.style.setProperty('-webkit-user-select', 'none'); document.body.style.setProperty('user-select', 'none'); try { window.getSelection().removeAllRanges(); } catch (_) {} cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); }
                if (st.moved) update();
            });
            window.addEventListener('mouseup', (e) => {
                if (!st) return;
                const s = st; endMq(); if (s.moved) mqEnd = Date.now();
                if (s.btn !== 2) { if (s.moved) treeMultiPaint(); return; }
                treeRight.recent = true; setTimeout(() => { treeRight.recent = false; }, 80);
                if (!s.moved) openTreeMenu(e.clientX, e.clientY, s.rowId); else treeMultiPaint();
            });
            // Suppr : supprime la sélection ; Échap : désélectionne (uniquement si le dernier clic était dans l'arborescence)
            let focusIn = false;
            document.addEventListener('mousedown', (e) => { focusIn = !!e.target.closest('#tree-sidebar-content'); }, true);
            document.addEventListener('keydown', (e) => {
                if (!focusIn || !treeMulti.size || !canEdit()) return;
                const t = e.target, tag = (t.tagName || '').toLowerCase();
                if (tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable) return;
                if (e.key === 'Escape') { treeMulti.clear(); treeMultiPaint(); }
                else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); treeDeleteMany([...treeMulti]); }
            }, true);
        }

function treeDragImage(e, n) {
            const g = document.createElement('div');
            g.textContent = n + ' éléments';
            g.style.cssText = 'position:fixed;top:-100px;left:-100px;padding:6px 12px;border-radius:12px;background:#5246EE;color:#fff;font:600 12px sans-serif';
            document.body.appendChild(g);
            try { e.dataTransfer.setDragImage(g, 10, 10); } catch (_) {}
            setTimeout(() => g.remove(), 0);
        }

let supabaseClient = null;

const ROLE_LABELS = { viewer: 'Observateur', editor: 'Peut modifier', admin: 'Admin' };

let myRole = 'admin';

window.toggleDarkMode = function() {
            const isDark = document.documentElement.classList.toggle('dark');
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
        }

function updateTreeIndicator() {
            const f = treeDestFolder();
            const el = document.getElementById('tree-dest');
            if (el) el.textContent = f ? `📁 Destination : ${f.name}` : '📁 Destination : racine du projet';
        }

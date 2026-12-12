/* MOBIUS — convertisseurs d'import (module MT), partagé par central et map */
const MT = (() => {
            const CL = { "'": "'", '"': '"', '«': '»', '“': '”', '‘': '’' };
            const PAL = ['#5246EE', '#ef4444', '#10b981', '#f59e0b', '#3b82f6', '#ec4899', '#14b8a6', '#8b5cf6'];
            const ALIAS = { prenom: 'firstname', first_name: 'firstname', nom: 'lastname', last_name: 'lastname', surnom: 'nickname', date_de_naissance: 'birthdate', lieu_de_residence: 'location' };
            const idn = s => sqlIdent(s, 'x');
            const pretty = s => /[A-Z\s]|[^\x00-\x7f]/.test(s) ? String(s) : String(s).replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
            const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
            const qi = s => '"' + String(s).replace(/"/g, '""') + '"';
            const qs = s => '"' + String(s).replace(/"/g, "'") + '"';
            const lit = v => v == null ? 'NULL' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? (isFinite(v) ? String(v) : 'NULL') : "'" + String(v).replace(/'/g, "''") + "'";
            const sy = (t, v) => !!t && t.t === 'sym' && t.v === v;
            const tmap = t => /int|num|dec|float|real|doub/i.test(t) ? 'number' : /bool/i.test(t) ? 'bool' : /date|time/i.test(t) ? 'date' : 'line';
            const isCmd = c => c.length > 1 && c[0].t === 'w' && /^(createlink|newlink|link)$/i.test(c[0].v) && sy(c[1], ':');

            // ---------- analyse ----------
            function tok(src) {
                const T = [], n = src.length; let i = 0, ln = 1;
                while (i < n) {
                    const c = src[i];
                    if (c === '\n') { ln++; i++; continue; }
                    if (/\s/.test(c)) { i++; continue; }
                    if (c === '-' && src[i + 1] === '-') {
                        let j = i; while (j < n && src[j] !== '\n') j++;
                        const m = src.slice(i, j).match(/^--\s*@card\s+(.+?)\s*$/);
                        if (m) T.push({ t: 'meta', v: m[1].replace(/^["«“'](.*)["»”']$/, '$1'), ln });
                        i = j; continue;
                    }
                    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2), j = e < 0 ? n : e + 2; ln += (src.slice(i, j).match(/\n/g) || []).length; i = j; continue; }
                    if (CL[c]) {
                        const cl = CL[c], l0 = ln; let j = i + 1, s = '';
                        for (;;) {
                            if (j >= n) throw Error(`Ligne ${l0} : guillemet non fermé`);
                            const d = src[j];
                            if (d === cl) { if (cl === c && src[j + 1] === c) { s += c; j += 2; continue; } break; }
                            if (d === '\n') ln++;
                            s += d; j++;
                        }
                        T.push({ t: c === '"' ? 'qid' : 'str', v: s, ln: l0 }); i = j + 1; continue;
                    }
                    const m2 = src.substr(i, 2);
                    if (m2 === '<=' || m2 === '>=' || m2 === '<>' || m2 === '!=') { T.push({ t: 'sym', v: m2, ln }); i += 2; continue; }
                    if ('(),;:=<>*'.includes(c)) { T.push({ t: 'sym', v: c, ln }); i++; continue; }
                    let j = i; while (j < n && !/[\s(),;:=<>*'"«»“”‘’]/.test(src[j])) j++;
                    if (j === i) j++;
                    T.push({ t: 'w', v: src.slice(i, j), ln }); i = j;
                }
                return T;
            }
            // une instruction se termine par « ; » ; une commande createLink / newLink peut aussi se terminer à la fin de la ligne
            function split(T) {
                const S = []; let cur = [];
                const flush = () => { if (cur.length) S.push(cur); cur = []; };
                for (const t of T) {
                    if (t.t === 'meta') { flush(); S.push([t]); continue; }
                    if (sy(t, ';')) { flush(); continue; }
                    if (isCmd(cur)) {
                        const p = cur[cur.length - 1], depth = cur.reduce((d, x) => d + (sy(x, '(') ? 1 : sy(x, ')') ? -1 : 0), 0);
                        if (t.ln > p.ln && !sy(p, ',') && depth <= 0) flush();
                    }
                    cur.push(t);
                }
                flush(); return S;
            }

            // ---------- exécution (sur une copie : tout ou rien) ----------
            function run(S, base) {
                const cp = x => JSON.parse(JSON.stringify(x));
                const D = { nodes: cp(base.nodes || []), links: cp(base.links || []), relationTypes: cp(base.relationTypes || []), fields: cp(Array.isArray(base.fields) ? base.fields : DEFAULT_FIELDS()) };
                const log = [], results = [], types = {}; let ins = 0, upd = 0, del = 0, lk = 0, md = 0, changed = false;
                const val = t => { if (!t) throw Error('valeur manquante'); if (t.t !== 'w') return t.v; const u = t.v.toUpperCase(); if (u === 'NULL') return null; if (u === 'TRUE') return true; if (u === 'FALSE') return false; return /^-?\d+(\.\d+)?$/.test(t.v) ? Number(t.v) : t.v; };
                const findF = c => { const k = idn(c); return D.fields.find(f => idn(f.label) === k || f.key === k) || D.fields.find(f => f.key && f.key === ALIAS[k]); };
                const getF = (c, type) => findF(c) || (() => { const f = { id: uid('f_'), label: pretty(c), type: type || 'line' }; D.fields.push(f); return f; })();
                const setV = (n, f, v) => {
                    if (v !== null && v !== '') {
                        if (f.type === 'number') { v = Number(v); if (!isFinite(v)) throw Error(`« ${f.label} » attend un nombre`); }
                        else if (f.type === 'bool') v = v === true || /^(true|1|oui|vrai)$/i.test(String(v));
                        else v = String(v);
                    }
                    if (f.key) { n[f.key] = v == null ? '' : v; if (f.key === 'birthdate') n.age = computeAge(n.birthdate || ''); }
                    else (n.custom ||= {})[f.id] = v;
                };
                const getV = (n, c) => { const u = c.toLowerCase(); if (u === 'id') return n.id; if (u === '_x') return n.x; if (u === '_y') return n.y; const f = findF(c); if (!f) throw Error(`colonne « ${c} » inconnue`); return fieldVal(n, f); };
                const ref = r => {
                    let n = D.nodes.find(x => x.id === r); if (n) return n;
                    const k = String(r).toLowerCase().trim(), m = D.nodes.filter(x => `${x.firstname || ''} ${x.lastname || ''}`.trim().toLowerCase() === k);
                    if (m.length === 1) return m[0];
                    throw Error(m.length ? `« ${r} » est ambigu (${m.length} personnes) : utilise l'id` : `personne « ${r} » introuvable`);
                };
                const place = n => {
                    if (isFinite(n.x) && isFinite(n.y)) return;
                    for (let i = D.nodes.length; ; i++) { const x = 60 + (i % 6) * 200, y = 60 + Math.floor(i / 6) * 150; if (!D.nodes.some(o => Math.abs(o.x - x) < 180 && Math.abs(o.y - y) < 120)) { n.x = x; n.y = y; return; } }
                };
                const cmp = (a, op, b) => {
                    if (op === 'LIKE') return new RegExp('^' + String(b).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i').test(String(a ?? ''));
                    const na = Number(a), nb = Number(b), num = a !== null && a !== '' && b !== null && isFinite(na) && isFinite(nb);
                    const x = num ? na : String(a ?? '').toLowerCase(), y = num ? nb : String(b ?? '').toLowerCase();
                    switch (op) { case '=': return x === y; case '!=': case '<>': return x !== y; case '<': return x < y; case '>': return x > y; case '<=': return x <= y; case '>=': return x >= y; }
                    throw Error(`opérateur « ${op} » non géré`);
                };
                const where = (tk, i) => {
                    const ors = [[]];
                    while (tk[i] && !/^(order|limit)$/i.test(tk[i].v)) {
                        const col = tk[i++].v; let op = tk[i] && tk[i].v.toUpperCase(), neg = false, f;
                        if (op === 'IS') { i++; if (tk[i] && /^not$/i.test(tk[i].v)) { neg = true; i++; } i++; f = n => { const v = getV(n, col); return (v == null || v === '') !== neg; }; }
                        else { if (op === 'NOT') { neg = true; i++; op = tk[i].v.toUpperCase(); } i++; const v = val(tk[i++]); f = n => cmp(getV(n, col), op, v) !== neg; }
                        ors[ors.length - 1].push(f);
                        const nx = tk[i];
                        if (nx && /^and$/i.test(nx.v)) i++; else if (nx && /^or$/i.test(nx.v)) { i++; ors.push([]); } else break;
                    }
                    return [n => ors.some(a => a.every(f => f(n))), i];
                };
                const link = (rel, a, b, directed) => {
                    const A = ref(a), B = ref(b);
                    if (A === B) throw Error('une personne ne peut pas être reliée à elle-même');
                    const res = addLinkTo(D.links, A.id, B.id, rel ? rel.id : '', directed);
                    if (res === 'exists') { log.push({ k: 'warn', m: `Lien déjà existant entre « ${a} » et « ${b} » : ignoré` }); return; }
                    if (res === 'merged') { log.push({ k: 'ok', m: `« ${a} » et « ${b} » : les deux sens ont fusionné en un lien normal` }); changed = true; return; }
                    lk++; changed = true;
                };
                // link: (typeLink: "Nom", a and b)  /  (typeLink: "Nom", from a to b) : modifie le lien EXISTANT entre deux personnes
                const editLink = (rel, a, b, directed) => {
                    const A = ref(a), B = ref(b);
                    if (A === B) throw Error('une personne ne peut pas être reliée à elle-même');
                    const between = D.links.filter(l => (l.sourceId === A.id && l.targetId === B.id) || (l.sourceId === B.id && l.targetId === A.id));
                    if (!between.length) { log.push({ k: 'warn', m: `Aucun lien entre « ${a} » et « ${b} » : utilise newLink pour le créer` }); return; }
                    const t = directed ? (between.find(l => isDirected(l) && l.sourceId === A.id) || (between.length === 1 ? between[0] : null))
                                       : (between.find(l => !isDirected(l)) || (between.length === 1 ? between[0] : null));
                    if (!t) throw Error(`plusieurs liens existent entre « ${a} » et « ${b} » : précise le sens avec « from X to Y », ou le lien normal avec « X and Y »`);
                    t.relationTypeId = rel ? rel.id : '';
                    if (directed) { t.sourceId = A.id; t.targetId = B.id; t.directed = true; } else delete t.directed;
                    md++; changed = true;
                };
                // createLink: (name: "Nom", color: "#hex")   |   newLink: (typeLink: "Nom", x and y, from x to z ...)
                // « to » = lien à sens unique (x → z), « and » = lien normal. Les parenthèses sont facultatives.
                const cmd = st => {
                    const kind = st[0].v.toLowerCase(); let i = 2, name = null, color = null, tl = null; const pairs = [];
                    while (i < st.length) {
                        const t = st[i], w = t.v.toLowerCase();
                        if (sy(t, ',') || sy(t, '(') || sy(t, ')')) { i++; continue; }
                        // clause de liens : from A [with B …] to C [to D …] (sens unique)   |   A [with B …] and C [and D …] (lien normal)
                        //   to = sens unique (flèche), and = lien normal ; chaque source est reliée à chaque cible
                        const isRef = x => x && x.t !== 'sym' && x.t !== 'meta';
                        const kw = x => x && x.t === 'w' ? x.v.toLowerCase() : '';
                        const isKey = t.t === 'w' && (w === 'name' || w === 'color' || w === 'typelink') && (sy(st[i + 1], ':') || sy(st[i + 1], '='));
                        if (!isKey && isRef(t)) {
                            let j = i; const hasFrom = kw(st[j]) === 'from'; if (hasFrom) j++;
                            const srcs = [], tgs = [];
                            const fmt = 'syntaxe attendue : from X [with Y,Z …] to A,B (sens unique) ou X [with Y,Z …] and A,B (lien normal)';
                            if (!isRef(st[j])) throw Error(fmt);
                            srcs.push(st[j++].v);
                            // Sources : syntaxes longues, courtes et mixtes acceptées (with b with c / with b,c / with b,c with d).
                            while (kw(st[j]) === 'with') {
                                j++;
                                if (!isRef(st[j])) throw Error('with : une personne est attendue après « with »');
                                srcs.push(st[j++].v);
                                while (sy(st[j], ',') && isRef(st[j + 1]) && !['to', 'and', 'with'].includes(kw(st[j + 1]))) {
                                    j++;
                                    srcs.push(st[j++].v);
                                }
                            }
                            // Cibles : « to e,f,g » / « and e,f,g », ainsi que les répétitions historiques.
                            while (kw(st[j]) === 'to' || kw(st[j]) === 'and') {
                                const d = kw(st[j]) === 'to'; j++;
                                if (!isRef(st[j])) throw Error(`« ${d ? 'to' : 'and'} » : une personne est attendue après`);
                                tgs.push([st[j++].v, d]);
                                while (sy(st[j], ',') && isRef(st[j + 1]) &&
                                       !['from', 'to', 'and', 'with', 'name', 'color', 'typelink'].includes(kw(st[j + 1])) &&
                                       !['to', 'and', 'with'].includes(kw(st[j + 2]))) {
                                    j++;
                                    tgs.push([st[j++].v, d]);
                                }
                            }
                            if (!tgs.length) throw Error(fmt);
                            if (new Set(tgs.map(x => x[1])).size > 1) throw Error('ne mélange pas « to » et « and » dans la même clause : sépare-les par une virgule');
                            if (tgs[0][1] && !hasFrom) throw Error('un lien à sens unique s\'écrit « from X to Y »');
                            if (!tgs[0][1] && hasFrom) throw Error('« from » ne s\'utilise qu\'avec « to » : écris « a and b » pour un lien normal');
                            srcs.forEach(a => tgs.forEach(([b, d]) => { if (a !== b) pairs.push([a, b, d]); }));
                            i = j; continue;
                        }
                        if (t.t === 'w' && (w === 'name' || w === 'color' || w === 'typelink') && (sy(st[i + 1], ':') || sy(st[i + 1], '='))) { const v = st[i + 2]; if (!v || v.t === 'sym') throw Error(`valeur manquante après ${t.v}`); if (w === 'name') name = v.v; else if (w === 'color') color = v.v; else tl = v.v; i += 3; continue; }
                        throw Error(`élément inattendu « ${t.v} »`);
                    }
                    if (kind === 'createlink') {
                        if (!name) throw Error('createLink : name: "…" est obligatoire');
                        if (!color) throw Error('createLink : color: "#……" est obligatoire');
                        if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) throw Error(`couleur « ${color} » invalide (attendu : #RRGGBB)`);
                        if (pairs.length) throw Error('createLink ne crée pas de lien : utilise newLink');
                        let rel = D.relationTypes.find(r => r.name.toLowerCase() === name.toLowerCase());
                        if (rel) { rel.color = color; log.push({ k: 'warn', m: `Le type « ${rel.name} » existait déjà : couleur mise à jour` }); }
                        else { rel = { id: uid('rel-'), name, color }; D.relationTypes.push(rel); log.push({ k: 'ok', m: `Type de lien « ${name} » ajouté à la légende` }); }
                        changed = true; return;
                    }
                    const cn = kind === 'link' ? 'link' : 'newLink';
                    if (!tl) throw Error(`${cn} : typeLink: "…" est obligatoire`);
                    if (!pairs.length) throw Error(`${cn} : from X [with Y,Z …] to A,B (sens unique) ou X [with Y,Z …] and A,B (lien normal) attendu`);
                    const rel = D.relationTypes.find(r => r.name.toLowerCase() === tl.toLowerCase() || r.id === tl);
                    if (!rel && !/^(none|aucun)$/i.test(tl)) throw Error(`type de lien « ${tl} » inconnu : crée-le d'abord avec createLink`);
                    if (kind === 'link') {
                        const n0 = D.links.length;
                        pairs.forEach(([a, b, directed]) => editLink(rel, a, b, directed));
                        normalizeLinkList(D.links);
                        if (D.links.length < n0) log.push({ k: 'ok', m: `${n0 - D.links.length} lien(s) fusionné(s) ou devenu(s) identique(s)` });
                        return;
                    }
                    pairs.forEach(([a, b, directed]) => link(rel, a, b, directed));
                };
                const exec = st => {
                    if (st[0].t === 'meta' || /^use$/i.test(st[0].v)) return;
                    if (/^alter$/i.test(st[0].v)) {
                        const k = st.findIndex(t => t.t === 'w' && /^add$/i.test(t.v)); let j = k + 1;
                        if (k < 0 || !st[j]) throw Error('ALTER TABLE nom ADD COLUMN colonne type attendu');
                        if (/^column$/i.test(st[j].v)) j++;
                        getF(st[j].v, tmap(st.slice(j + 1).map(t => t.v).join(' '))); changed = true; return;
                    }
                    if (isCmd(st)) return cmd(st);
                    const w0 = st[0].v.toUpperCase(); let i = 1;
                    if (w0 === 'CREATE') {
                        if (/^(table|card)$/i.test(st[i].v)) i++;
                        if (/^if$/i.test(st[i].v)) i += 3;
                        i++;
                        if (!sy(st[i], '(')) throw Error('« ( » attendue après le nom de la table');
                        i++; let n = 0;
                        while (i < st.length) {
                            const nm = st[i++]; if (sy(nm, ')')) break;
                            let depth = 0, ty = '';
                            while (i < st.length && !(depth === 0 && (sy(st[i], ',') || sy(st[i], ')')))) { if (sy(st[i], '(')) depth++; if (sy(st[i], ')')) depth--; ty += ' ' + st[i].v; i++; }
                            if (sy(st[i], ',')) i++;
                            const u = nm.v.toLowerCase();
                            if (u === 'id' || u === '_x' || u === '_y' || /^(primary|foreign|unique|constraint|check)$/.test(u)) continue;
                            getF(nm.v, tmap(ty)); n++;
                        }
                        log.push({ k: 'ok', m: `Table : ${n} colonne(s) prises en compte` }); changed = true; return;
                    }
                    if (w0 === 'INSERT') {
                        if (/^into$/i.test(st[i].v)) i++;
                        i++; let cols;
                        if (sy(st[i], '(')) { cols = []; i++; while (!sy(st[i], ')')) { if (!sy(st[i], ',')) cols.push(st[i].v); i++; } i++; }
                        else cols = ['id', ...D.fields.map(f => f.label)];
                        if (!/^values$/i.test(st[i].v)) throw Error('VALUES attendu');
                        i++;
                        while (sy(st[i], '(')) {
                            i++; const vs = [];
                            while (!sy(st[i], ')')) { if (!sy(st[i], ',')) vs.push(val(st[i])); i++; }
                            i++;
                            if (vs.length !== cols.length) throw Error(`${cols.length} colonnes mais ${vs.length} valeurs`);
                            const nd = {}; let id = null;
                            cols.forEach((c, k) => { const u = c.toLowerCase(); if (u === 'id') id = vs[k]; else if (u === '_x') nd.x = Number(vs[k]); else if (u === '_y') nd.y = Number(vs[k]); });
                            nd.id = id != null && id !== '' ? String(id) : uid('node-');
                            if (D.nodes.some(x => x.id === nd.id)) throw Error(`id « ${nd.id} » déjà utilisé`);
                            cols.forEach((c, k) => { const u = c.toLowerCase(); if (u !== 'id' && u !== '_x' && u !== '_y') setV(nd, getF(c), vs[k]); });
                            place(nd); D.nodes.push(nd); ins++; changed = true;
                            if (sy(st[i], ',')) i++;
                        }
                        return;
                    }
                    if (w0 === 'UPDATE') {
                        i = 2; if (!/^set$/i.test(st[i].v)) throw Error('SET attendu');
                        i++; const sets = [];
                        for (;;) { const c = st[i++].v; i++; sets.push([c, val(st[i++])]); if (sy(st[i], ',')) i++; else break; }
                        let f = () => true; if (st[i] && /^where$/i.test(st[i].v)) [f, i] = where(st, i + 1);
                        const hit = D.nodes.filter(f);
                        hit.forEach(n => sets.forEach(([c, v]) => { const u = c.toLowerCase(); if (u === '_x') n.x = Number(v); else if (u === '_y') n.y = Number(v); else if (u === 'id') throw Error("l'id ne peut pas être modifié"); else setV(n, getF(c), v); }));
                        upd += hit.length; changed = true; return;
                    }
                    if (w0 === 'DELETE') {
                        if (/^from$/i.test(st[i].v)) i++;
                        i++; let f = () => true; if (st[i] && /^where$/i.test(st[i].v)) [f, i] = where(st, i + 1);
                        const ids = new Set(D.nodes.filter(f).map(n => n.id));
                        D.nodes = D.nodes.filter(n => !ids.has(n.id)); D.links = D.links.filter(l => !ids.has(l.sourceId) && !ids.has(l.targetId));
                        del += ids.size; changed = true; return;
                    }
                    if (w0 === 'SELECT') {
                        const cols = [];
                        while (!/^from$/i.test(st[i].v)) { if (!sy(st[i], ',')) cols.push(st[i].v); i++; }
                        i += 2; let f = () => true; if (st[i] && /^where$/i.test(st[i].v)) [f, i] = where(st, i + 1);
                        let ord = null, desc = false, lim = Infinity;
                        while (st[i]) {
                            const u = st[i].v.toUpperCase();
                            if (u === 'ORDER') { i += 2; ord = st[i++].v; if (st[i] && /^(asc|desc)$/i.test(st[i].v)) desc = st[i++].v.toUpperCase() === 'DESC'; }
                            else if (u === 'LIMIT') { lim = Number(st[i + 1].v); i += 2; }
                            else throw Error(`« ${st[i].v} » inattendu`);
                        }
                        const cs = cols[0] === '*' ? ['id', ...D.fields.map(x => x.label)] : cols;
                        let rs = D.nodes.filter(f);
                        if (ord) rs = rs.slice().sort((a, b) => { const x = getV(a, ord), y = getV(b, ord); return (x > y ? 1 : x < y ? -1 : 0) * (desc ? -1 : 1); });
                        rs = rs.slice(0, lim);
                        results.push({ cols: cs, rows: rs.map(n => cs.map(c => getV(n, c))) });
                        log.push({ k: 'ok', m: `SELECT : ${rs.length} ligne(s)` }); return;
                    }
                    throw Error(`instruction non reconnue : ${st[0].v}`);
                };
                S.forEach(st => { try { exec(st); } catch (e) { throw Error(`Ligne ${st[0].ln} : ${e instanceof TypeError ? 'syntaxe invalide' : e.message}`); } });
                if (ins) log.push({ k: 'ok', m: `${ins} personne(s) ajoutée(s)` });
                if (upd) log.push({ k: 'ok', m: `${upd} personne(s) modifiée(s)` });
                if (del) log.push({ k: 'ok', m: `${del} personne(s) supprimée(s)` });
                if (lk) log.push({ k: 'ok', m: `${lk} lien(s) créé(s)` });
                if (md) log.push({ k: 'ok', m: `${md} lien(s) modifié(s)` });
                return { D, log, results, changed };
            }

            // routage : CREATE TABLE|CARD crée une nouvelle carte (les instructions suivantes la visent), USE désigne une autre carte ; sans CREATE tout vise la carte courante
            function runAll(S) {
                const G = [{ ident: currentCard.name || '', label: 'carte actuelle', base: currentCard, st: [] }];
                let act = G[0], title = null, made = false;
                const find = n => G.find(g => idn(g.ident) === idn(n) || idn(g.label) === idn(n));
                const tn = st => {
                    const u = st[0].v.toUpperCase(); let i = 1;
                    if (u === 'INSERT') { if (/^into$/i.test(st[i].v)) i++; return st[i]; }
                    if (u === 'UPDATE') return st[1];
                    if (u === 'DELETE') { if (/^from$/i.test(st[i].v)) i++; return st[i]; }
                    if (u === 'SELECT') return st[st.findIndex(t => t.t === 'w' && /^from$/i.test(t.v)) + 1];
                    return null;
                };
                S.forEach(st => {
                    if (st[0].t === 'meta') { title = st[0].v; return; }
                    const u = st[0].t === 'w' ? st[0].v.toUpperCase() : '';
                    try {
                        if (u === 'CREATE') {
                            let j = 1; if (/^(table|card)$/i.test(st[j].v)) j++; if (/^if$/i.test(st[j].v)) j += 3;
                            const nt = st[j]; if (!nt) throw Error('nom de la table manquant');
                            act = { ident: nt.v, label: title || (nt.t === 'w' ? pretty(nt.v) : nt.v), base: {}, st: [st], isNew: true }; G.push(act); made = true; title = null; return;
                        }
                        if (u === 'USE') { let j = 1; if (/^(table|card)$/i.test(st[j].v)) j++; const g = st[j] && find(st[j].v); if (!g) throw Error(`carte « ${st[j] ? st[j].v : ''} » inconnue`); act = g; return; }
                        let g = act; const t = tn(st);
                        if (t && t.t !== 'sym') { const f = find(t.v); if (f) g = f; else if (made) throw Error(`table « ${t.v} » inconnue : crée-la d'abord ou utilise USE`); }
                        g.st.push(st);
                    } catch (e) { throw Error(`Ligne ${st[0].ln} : ${e.message}`); }
                });
                const outs = G.map(g => ({ g, r: run(g.st, g.base) })), log = [], results = [];
                outs.forEach(o => { o.r.log.forEach(l => log.push(G.length > 1 ? { ...l, m: `« ${o.g.label} » : ${l.m}` } : l)); results.push(...o.r.results); });
                return { cur: outs[0].r, news: outs.slice(1).map(o => ({ label: o.g.label, D: o.r.D })), log, results };
            }

            // un script (une ou plusieurs tables) -> une carte par CREATE TABLE
            function toCards(src, fname) {
                const segs = []; let cur = null, title = null;
                split(tok(src)).forEach(st => {
                    if (st[0].t === 'meta') { title = st[0].v; return; }
                    if (st[0].t === 'w' && /^create$/i.test(st[0].v)) {
                        let j = st.findIndex(t => t.t === 'w' && /^(table|card)$/i.test(t.v)) + 1;
                        if (st[j] && /^if$/i.test(st[j].v)) j += 3;
                        cur = { title, tn: st[j] ? st[j].v : '', st: [] }; segs.push(cur); title = null;
                    } else if (!cur) { cur = { title, tn: '', st: [] }; segs.push(cur); }
                    cur.st.push(st);
                });
                const base = String(fname || 'Carte importée').replace(/\.[^.]+$/, '');
                return segs.map(s => {
                    const r = run(s.st, {});
                    return { id: 'item_' + Date.now() + Math.random().toString(36).slice(2, 7), name: s.title || (segs.length === 1 ? base : pretty(s.tn)), type: 'card', links: r.D.links, nodes: r.D.nodes, content: '', relationTypes: r.D.relationTypes, fields: r.D.fields };
                });
            }

            // ---------- tables -> SQL (format Mobius : labels exacts, positions, légende et liens) ----------
            function emit(tables, o = {}) {
                const ty = { line: 'TEXT', text: 'TEXT', number: 'NUMERIC', bool: 'BOOLEAN', date: 'DATE' };
                const out = [o.head || '-- Mobius'];
                tables.forEach(t => {
                    const cn = c => qi(o.mobius ? c.label : c.name), xy = o.mobius && t.rows.some(r => typeof r.x === 'number');
                    const hasId = t.rows.some(r => r.id !== undefined);
                    const cd = [...(hasId ? ['  "id" TEXT PRIMARY KEY'] : []), ...t.cols.map(c => `  ${cn(c)} ${ty[c.type] || 'TEXT'}`), ...(xy ? ['  "_x" NUMERIC', '  "_y" NUMERIC'] : [])];
                    const names = [...(hasId ? ['"id"'] : []), ...t.cols.map(cn), ...(xy ? ['"_x"', '"_y"'] : [])].join(', ');
                    if (o.mobius && !o.noCreate) out.push(`\n-- @card ${qs(t.title || t.name)}`);
                    if (o.noCreate) { out.push(''); t.cols.forEach(c => out.push(`ALTER TABLE ${qi(t.name)} ADD COLUMN ${cn(c)} ${ty[c.type] || 'TEXT'};`)); } else out.push(`\nCREATE TABLE ${qi(t.name)} (\n${cd.join(',\n')}\n);`);
                    t.rows.forEach(r => out.push(`INSERT INTO ${qi(t.name)} (${names}) VALUES (${[...(hasId ? [lit(r.id)] : []), ...r.vals.map(lit), ...(xy ? [lit(r.x), lit(r.y)] : [])].join(', ')});`));
                    const rels = t.rels || (t.card && t.card.relationTypes) || [], lks = t.links || (t.card && t.card.links) || [];
                    if (o.mobius && (rels.length || lks.length)) {
                        const key = {}, g = {}; out.push('');
                        rels.forEach(r => { key[r.id] = r.name; out.push(`createLink: (name: ${qs(r.name)}, color: ${qs(r.color || '#5246EE')});`); });
                        // « to » = sens unique (source → cible), « and » = lien normal
                        lks.forEach(l => (g[key[l.relationTypeId] || 'none'] ||= []).push((l.directed === true ? `from ${lit(l.sourceId)} to ${lit(l.targetId)}` : `${lit(l.sourceId)} and ${lit(l.targetId)}`)));
                        Object.entries(g).forEach(([k, a]) => out.push(`newLink: (typeLink: ${k === 'none' ? 'none' : qs(k)}, ${a.join(', ')});`));
                    }
                });
                return out.join('\n') + '\n';
            }

            // ---------- fichiers csv / xlsx / json -> tables ----------
            const csvParse = (t, sep) => {
                const R = []; let r = [], c = '', q = false;
                for (let i = 0; i < t.length; i++) {
                    const ch = t[i];
                    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
                    else if (ch === '"') q = true;
                    else if (ch === sep) { r.push(c); c = ''; }
                    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; r.push(c); c = ''; R.push(r); r = []; }
                    else c += ch;
                }
                if (c !== '' || r.length) { r.push(c); R.push(r); }
                return R.filter(x => x.some(v => String(v).trim() !== ''));
            };
            function aoaTable(aoa, name) {
                if (!aoa || !aoa.length) return null;
                const H = aoa[0].map(h => String(h == null ? '' : h).trim()), idI = H.findIndex(h => h.toLowerCase() === 'id');
                const idx = H.map((h, k) => k).filter(k => H[k] && k !== idI);
                const cast = v => v instanceof Date ? v.toISOString().slice(0, 10) : (v === '' || v === undefined ? null : v);
                const rows = aoa.slice(1).map(r => ({ id: idI >= 0 && r[idI] != null && r[idI] !== '' ? String(r[idI]) : undefined, raw: idx.map(k => cast(r[k])) }));
                const cols = idx.map((k, j) => {
                    const vs = rows.map(r => r.raw[j]).filter(v => v !== null); let type = 'line';
                    if (vs.length) {
                        if (vs.every(v => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && isFinite(Number(v.replace(',', '.'))) && !/^0\d/.test(v.trim())))) type = 'number';
                        else if (vs.every(v => typeof v === 'boolean' || /^(true|false|vrai|faux)$/i.test(String(v)))) type = 'bool';
                        else if (vs.every(v => /^\d{4}-\d{2}-\d{2}$/.test(String(v)))) type = 'date';
                    }
                    return { name: idn(H[k]), label: H[k], type };
                });
                rows.forEach(r => { r.vals = r.raw.map((v, j) => v === null ? null : cols[j].type === 'number' ? Number(String(v).replace(',', '.')) : cols[j].type === 'bool' ? (v === true || /^(true|vrai)$/i.test(String(v))) : String(v)); });
                return { name: idn(name), title: name, cols, rows };
            }
            function jsonTables(d, base) {
                if (d && Array.isArray(d.tables)) return d.tables.map(t => {
                    const cols = (t.columns || []).filter(c => c.name !== 'id').map(c => ({ name: c.name, label: c.label || c.name, type: c.type === 'text' ? 'line' : (c.type || 'line') }));
                    return { name: t.table || idn(t.title || base), title: t.title || t.table || base, cols, rows: (t.rows || []).map(r => ({ id: r.id, x: r._x, y: r._y, vals: cols.map(c => r[c.name] ?? null) })), rels: t.relationTypes, links: t.links };
                });
                if (d && Array.isArray(d.nodes) && Array.isArray(d.links)) return buildTables([{ card: { ...d, name: d.name || base }, fieldIds: null }]);
                if (!Array.isArray(d) || !d.length || typeof d[0] !== 'object') throw Error("JSON non reconnu (attendu : tables Mobius, carte ou tableau d'objets)");
                const keys = [...new Set(d.flatMap(o => Object.keys(o)))];
                return [aoaTable([keys, ...d.map(o => keys.map(k => o[k] == null ? null : typeof o[k] === 'object' ? JSON.stringify(o[k]) : o[k]))], base)];
            }
            async function fileTables(file) {
                const ext = ((file.name.match(/\.([^.]+)$/) || [])[1] || '').toLowerCase(), base = file.name.replace(/\.[^.]+$/, '');
                if (ext === 'csv') {
                    const t = (await file.text()).replace(/^\ufeff/, ''), l = t.split(/\r?\n/)[0] || '';
                    const sep = [';', '\t', ','].map(s => [s, l.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
                    const tb = aoaTable(csvParse(t, sep), base); if (!tb) throw Error('fichier vide'); return [tb];
                }
                if (ext === 'xlsx' || ext === 'xls') {
                    if (typeof XLSX === 'undefined') throw Error('bibliothèque Excel non chargée');
                    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
                    const out = wb.SheetNames.map(n => aoaTable(XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }), wb.SheetNames.length > 1 ? n : base)).filter(Boolean);
                    if (!out.length) throw Error('classeur vide'); return out;
                }
                if (ext === 'zip') {
                    if (typeof JSZip === 'undefined') throw Error('bibliothèque ZIP non chargée');
                    const z = await JSZip.loadAsync(await file.arrayBuffer()), out = [];
                    const names = Object.keys(z.files).filter(n => !z.files[n].dir && !/(^|\/)(__MACOSX|\.)/.test(n) && /\.(csv|xlsx|xls|json)$/i.test(n)).sort();
                    for (const n of names) out.push(...await fileTables(new File([await z.files[n].async('blob')], n.split('/').pop())));
                    if (!out.length) throw Error('aucun fichier csv dans le zip'); return out;
                }
                if (ext === 'json' || ext === 'mobius') return jsonTables(JSON.parse((await file.text()).replace(/^\ufeff/, '')), base);
                throw Error('format non géré');
            }
            async function isTabularJson(file) {
                try { const d = JSON.parse(await file.text()); return !(d && Array.isArray(d.nodes) && Array.isArray(d.links)) && (Array.isArray(d.tables) || (Array.isArray(d) && d.length > 0 && typeof d[0] === 'object')); } catch (e) { return false; }
            }
            async function fileToCards(file) {
                if (/\.(?:mobql|mql|sql)$/i.test(file.name)) return toCards(await file.text(), file.name);
                return toCards(emit(await fileTables(file), { mobius: true }), file.name);
            }

            // ---------- interface : console SQL ----------
            const EXAMPLE = `-- CREATE CARD (ou CREATE TABLE) crée une nouvelle carte dans l'arborescence
CREATE CARD equipe (id TEXT PRIMARY KEY, "Prénom" TEXT, "Nom" TEXT, "Poste" TEXT);
INSERT INTO equipe (id, "Prénom", "Nom", "Poste") VALUES
  ('a', 'Alice', 'Martin', 'Cheffe de projet'),
  ('b', 'Bruno', 'Durand', 'Développeur'),
  ('c', 'Chloé', 'Petit', 'Designer');

-- Types de lien (name et color obligatoires), puis liens
createLink: (name: "Collègue", color: "#5246EE");
createLink: (name: "Ami", color: "#10b981");
createLink: (name: "Mentor", color: "#f59e0b");
-- and = lien normal, to = lien à sens unique (flèche)
newLink: (typeLink: "Collègue", a and b);
newLink: (typeLink: "Ami", b and c);
-- sens unique (avec from) : from a with b to c  =  a vers c + b vers c
newLink: (typeLink: "Mentor", from a with b to c);
`;
            const HELP = `<p><b>MQL</b> (Mobius Query Language) : accepte le SQL pris en charge par Mobius et ajoute les commandes spécifiques aux relations. <b>SQL compatible</b> : CREATE TABLE (ou CREATE CARD), INSERT INTO, UPDATE … SET … WHERE, DELETE FROM … WHERE, SELECT … WHERE / ORDER BY / LIMIT. Une colonne = un champ de l'inspecteur, une ligne = une personne. Colonnes spéciales : <code>id</code>, <code>_x</code>, <code>_y</code> (position, sinon placement automatique).</p>
<p class="mt-2"><b>Où ça s'exécute</b> : sans CREATE, tout s'exécute dans la carte où tu as ouvert cette console. Avec CREATE, une nouvelle carte est ajoutée à l'arborescence avec tout son contenu, et les instructions qui suivent (dont createLink / newLink) s'appliquent à elle. Pour revenir à une autre carte : <code>USE CARD nom;</code> ou nomme-la dans l'instruction (<code>INSERT INTO nom …</code>).</p>
<p class="mt-2"><b>createLink: (name: "Nom", color: "#RRGGBB");</b> crée un type de lien dans la légende (name et color obligatoires).</p>
<p class="mt-2"><b>newLink: (typeLink: "Nom", x and y, from x to z);</b> crée un ou plusieurs liens du type choisi (la liste des types apparaît pendant la saisie, Tab pour valider). x et y sont des id ou des « Prénom Nom ». <code>typeLink: none</code> : lien sans type.</p>
<p class="mt-2"><code>and</code> = lien normal (dans les deux sens). <code>to</code> = lien à sens unique : <code>from x to y</code> trace une flèche de x vers y. Si tu crées <code>from x to y</code> puis <code>from y to x</code> avec le même type, les deux fusionnent en un lien normal. Les parenthèses sont facultatives.</p>
<p class="mt-2"><b>Raccourcis</b> : <code>with</code> ajoute des sources, on peut enchaîner des cibles, et chaque source est reliée à chaque cible (jamais entre elles). <code>from a with b to c</code> = a→c, b→c. <code>from a with b,c to d,e</code> = a→d, a→e, b→d, b→e, c→d, c→e. Les formes longues (<code>with b with c</code>, <code>to d to e</code>, <code>and d and e</code>), courtes (<code>with b,c</code>, <code>to d,e</code>, <code>and d,e</code>) et mixtes (<code>with b,c with d</code>, <code>to e,f to g</code>) sont toutes équivalentes et restent acceptées. Pareil avec <code>and</code>, mais <b>sans</b> <code>from</code> : <code>a with b and c</code> = a–c, b–c. <code>from</code> est obligatoire avec <code>to</code> et interdit avec <code>and</code>. On ne mélange pas <code>to</code> et <code>and</code> dans une même clause : sépare-les par une virgule.</p>
<p class="mt-2"><b>link: (typeLink: "Nom", a and b);</b> <b>modifie</b> le lien déjà existant entre a et b (type et sens) au lieu d'en créer un, avec la même syntaxe que newLink : <code>link: (typeLink: "Ami", a and b)</code> le rend normal et de type Ami, <code>link: (typeLink: "Mentor", from a to b)</code> le rend à sens unique a→b (même avec <code>with</code> / plusieurs cibles). S'il n'y a aucun lien, rien n'est créé (un avertissement t'invite à utiliser newLink). S'il y en a plusieurs entre les deux personnes, <code>and</code> vise le lien normal et <code>from a to b</code> le lien a→b ; sinon une erreur te demande de préciser.</p>
<p class="mt-2">Les instructions finissent par « ; » (ou à la fin de la ligne pour createLink / newLink). Tab indente, Maj+Tab désindente et Entrée applique une indentation contextuelle. Tout est exécuté ou rien : en cas d'erreur, rien n'est modifié. Annulable avec Ctrl+Z pour la carte courante.</p>
<p class="mt-2">Dépose un fichier <b>.mobql, .sql, .csv, .xlsx, .json</b> : il est converti en MQL dans l'éditeur (donc il s'ajoute à la carte ouverte, sauf si tu écris CREATE CARD), tu relis puis tu exécutes. Importé dans l'arborescence, il crée une nouvelle carte. Seuls le MQL, le JSON et le .mobius gardent les liens, leurs types et leurs noms.</p>`;
const HLRE = /(--[^\n]*)|("(?:[^"]|"")*"|'(?:[^']|'')*'|«[^»]*»|“[^”]*”)|\b(createLink|newLink|interLink|link)\b|\b(name|color|typeLink|to)\b|\b(CREATE|TABLE|CARD|USE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|FROM|WITH|WHERE|SELECT|ORDER|BY|LIMIT|AND|OR|NOT|NULL|LIKE|IS|ALTER|ADD|COLUMN|PRIMARY|KEY|IF|EXISTS|ASC|DESC|TRUE|FALSE)\b|\b(TEXT|NUMERIC|BOOLEAN|DATE|INTEGER|INT)\b|(\b\d+(?:\.\d+)?\b)/gi;
            const HLC = ['text-slate-400', 'text-emerald-600 dark:text-emerald-400', 'text-pink-600 dark:text-pink-400 font-bold', 'text-sky-600 dark:text-sky-400', 'text-[#5246EE] dark:text-indigo-400 font-semibold', 'text-violet-500', 'text-amber-600 dark:text-amber-400'];
            const hl = (t, nl = true) => {
                let o = '', i = 0, m; HLRE.lastIndex = 0;
                while ((m = HLRE.exec(t))) { o += escapeHtml(t.slice(i, m.index)); o += `<span class="${HLC[m.slice(1).findIndex(Boolean)]}">${escapeHtml(m[0])}</span>`; i = m.index + m[0].length; }
                return o + escapeHtml(t.slice(i)) + (nl ? '\n' : '');
            };
            let keyH = null;
            function close() { const o = document.getElementById('mt-page'); if (o) o.remove(); if (keyH) document.removeEventListener('keydown', keyH); keyH = null; }
            function open() {
                if (document.getElementById('mt-page')) return;
                const ov = document.createElement('div');
                ov.id = 'mt-page'; ov.className = 'fixed inset-0 z-[90] bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex flex-col text-xs';
                const bt = 'px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-medium flex items-center gap-1.5';
                ov.innerHTML = `
                    <div class="flex items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-slate-800">
                        <div class="flex items-center gap-2 font-bold text-sm"><i data-lucide="terminal" class="w-4 h-4 text-[#5246EE]"></i> Console MQL Mobius</div>
                        <button id="mt-close" class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-800" aria-label="Fermer"><i data-lucide="x" class="w-4 h-4 pointer-events-none"></i></button>
                    </div>
                    <div class="flex-1 min-h-0 flex flex-col lg:flex-row gap-4 p-4 lg:p-5">
                        <section id="mt-drop" class="flex-1 min-w-0 flex flex-col gap-2 relative">
                            <div class="flex flex-wrap gap-2">
                                <label class="${bt} cursor-pointer"><i data-lucide="file-up" class="w-3.5 h-3.5"></i> Importer un fichier<input id="mt-file" type="file" multiple accept=".mobql,.mql,.sql,.csv,.xlsx,.xls,.json,.mobius" class="hidden"></label>
                                <button id="mt-ex" class="${bt}"><i data-lucide="lightbulb" class="w-3.5 h-3.5"></i> Exemple</button>
                                <button id="mt-clear" class="${bt}"><i data-lucide="eraser" class="w-3.5 h-3.5"></i> Effacer</button>
                                <span class="flex-1"></span>
                                <button id="mt-run" class="px-4 py-2 rounded-xl bg-[#5246EE] hover:bg-[#4538d8] text-white font-semibold flex items-center gap-1.5"><i data-lucide="play" class="w-3.5 h-3.5"></i> Exécuter <span class="opacity-60 font-normal hidden sm:inline">Ctrl+Entrée</span></button>
                            </div>
                            <div class="relative flex-1 min-h-[220px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 focus-within:ring-1 focus-within:ring-[#5246EE]">
                                <pre id="mt-hl" aria-hidden="true" class="absolute inset-0 m-0 p-3 overflow-x-hidden overflow-y-scroll pointer-events-none font-mono text-[12px] leading-relaxed whitespace-pre-wrap break-words text-slate-700 dark:text-slate-200" style="tab-size:2"></pre>
                                <textarea id="mt-src" spellcheck="false" placeholder="Écris du MQL ou du SQL (Tab et indentation automatique), ou importe un fichier .mobql / .sql / .csv / .xlsx / .json" class="absolute inset-0 w-full h-full m-0 p-3 bg-transparent font-mono text-[12px] leading-relaxed whitespace-pre-wrap break-words resize-none focus:outline-none caret-slate-800 dark:caret-white" style="color:transparent;tab-size:2"></textarea>
                                <div id="mt-ac" class="hidden absolute z-10 max-w-[90%] flex flex-wrap gap-1.5 p-2 rounded-xl shadow-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"></div>
                            </div>
                            <div id="mt-dz" class="hidden absolute inset-0 rounded-2xl border-2 border-dashed border-[#5246EE] bg-[#5246EE]/10 flex items-center justify-center font-semibold text-[#5246EE] pointer-events-none">Dépose ton fichier ici</div>
                        </section>
                        <aside class="lg:w-96 shrink-0 min-h-0 overflow-y-auto space-y-3">
                            <div class="font-bold uppercase tracking-wider text-[10px] text-slate-500">Résultat</div>
                            <div id="mt-out" class="space-y-2"><div class="text-slate-400">Rien d'exécuté pour l'instant.</div></div>
                            <details class="rounded-2xl bg-slate-50 dark:bg-slate-900 p-3 text-slate-600 dark:text-slate-300"><summary class="cursor-pointer font-semibold">Syntaxe et aide</summary><div class="mt-2">${HELP}</div></details>
                        </aside>
                    </div>`;
                document.body.appendChild(ov); lucide.createIcons();
                const $ = id => ov.querySelector('#' + id), src = $('mt-src'), out = $('mt-out'), e = escapeHtml;
                const msg = (k, m) => { out.innerHTML = `<div class="rounded-xl p-3 ${k === 'err' ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600' : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'}">${e(m)}${k === 'err' ? '<div class="mt-1 opacity-70">Rien n\'a été modifié.</div>' : ''}</div>`; };
                const show = r => {
                    const C = { ok: 'text-emerald-600', warn: 'text-amber-600' };
                    out.innerHTML = (r.log.map(l => `<div class="${C[l.k]}">${l.k === 'ok' ? '✓' : '⚠'} ${e(l.m)}</div>`).join('') || '<div class="text-slate-400">Aucune instruction.</div>') +
                        r.results.map(t => `<div class="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"><table class="w-full text-left"><thead class="bg-slate-50 dark:bg-slate-900"><tr>${t.cols.map(c => `<th class="px-2 py-1.5 font-semibold whitespace-nowrap">${e(String(c))}</th>`).join('')}</tr></thead><tbody>${t.rows.map(r => `<tr class="border-t border-slate-100 dark:border-slate-800">${r.map(v => `<td class="px-2 py-1.5 whitespace-nowrap">${v == null ? '<span class="text-slate-300">NULL</span>' : e(String(v))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`).join('');
                };
                // interLink: (from PERSON of "CARTE" to PERSON of "CARTE", PERSON of "CARTE");
                const parseInterLink = st => {
                    const word = (t, v) => t && t.t === 'w' && t.v.toLowerCase() === v;
                    let i = 2;
                    if (!sy(st[1], ':') || !sy(st[i++], '(') || !word(st[i++], 'from')) throw Error('interLink : syntaxe attendue (from personne of "Carte" to personne of "Carte")');
                    const person = () => {
                        const p = st[i++];
                        if (!p || p.t === 'sym' || !word(st[i++], 'of')) throw Error('interLink : personne of "Carte" attendu');
                        const c = st[i++];
                        if (!c || c.t === 'sym') throw Error('interLink : nom de carte manquant');
                        return { person: p.v, card: c.v };
                    };
                    const from = person();
                    if (!word(st[i++], 'to')) throw Error('interLink : « to » attendu');
                    const targets = [person()];
                    while (sy(st[i], ',')) { i++; targets.push(person()); }
                    if (!sy(st[i++], ')') || i !== st.length) throw Error('interLink : fermeture « ) » attendue');
                    return { from, targets };
                };
                const resolveInterPerson = ({ person, card }) => {
                    const cards = [];
                    (function walk(items) { (items || []).forEach(c => { if (c.type === 'card') cards.push(c); if (c.children) walk(c.children); }); })(projectData.tree);
                    const matches = cards.filter(c => c.id === card || c.name?.toLowerCase() === String(card).toLowerCase());
                    if (matches.length !== 1) throw Error(`Carte « ${card} » ${matches.length ? 'ambiguë' : 'introuvable'}`);
                    const c = matches[0];
                    const found = (c.nodes || []).filter(n => n.id === person || `${n.firstname || ''} ${n.lastname || ''}`.trim().toLowerCase() === String(person).toLowerCase());
                    if (found.length !== 1) throw Error(`Personne « ${person} » ${found.length ? 'ambiguë' : 'introuvable'} dans « ${card} »`);
                    return { card: c, node: found[0] };
                };
                const runIt = async () => {
                    let R, crossOps = [];
                    try {
                        const statements = split(tok(src.value));
                        const standard = [];
                        for (const st of statements) {
                            if (st[0]?.t === 'w' && /^interlink$/i.test(st[0].v)) crossOps.push(parseInterLink(st));
                            else standard.push(st);
                        }
                        if (crossOps.length && !projectData) throw Error('interLink nécessite un projet contenant les cartes.');
                        R = runAll(standard);
                        crossOps = crossOps.map(op => ({
                            from: resolveInterPerson(op.from),
                            targets: op.targets.map(resolveInterPerson)
                        }));
                        if (crossOps.some(op => op.targets.some(t => t.card.id === op.from.card.id))) throw Error('interLink : source et destination doivent appartenir à des cartes différentes.');
                    } catch (err) { msg('err', err.message); return; }
                    if (R.news.length && !projectData) { msg('err', "Créer une carte nécessite d'être dans un projet (arborescence). Rien n'a été modifié."); return; }
                    if ((R.cur.changed || R.news.length || crossOps.length) && !requireEdit()) return;
                    if (R.cur.changed) {
                        const D = R.cur.D;
                        currentCard.nodes = D.nodes; currentCard.links = D.links; currentCard.relationTypes = D.relationTypes; currentCard.fields = D.fields;
                        selectedNodeIds = selectedNodeIds.filter(id => currentCard.nodes.some(n => n.id === id));
                        await saveCurrentMapState(); renderCanvasNodes(); renderLegendList(); renderInspector();
                    }
                    if (crossOps.length) {
                        let count = 0;
                        crossOps.forEach(op => op.targets.forEach(target => {
                            if (op.from.card.id === target.card.id) return;
                            linkNodes(op.from.card, op.from.node, target.card, target.node);
                            count++;
                        }));
                        await saveCurrentMapState();
                        renderCanvasNodes(); renderInspector();
                        R.log.push({ k: 'ok', m: `${count} interLink(s) créés entre cartes` });
                    }
                    if (R.news.length) {
                        R.news.forEach(g => treeInsert({ id: 'item_' + Date.now() + Math.random().toString(36).slice(2, 7), name: g.label, type: 'card', links: g.D.links, nodes: g.D.nodes, content: '', relationTypes: g.D.relationTypes, fields: g.D.fields }, { folderId: typeof treeSelectedId !== 'undefined' ? treeSelectedId : null }));
                        refreshTree(); showToast(`${R.news.length} carte(s) créée(s) dans l'arborescence.`);
                    }
                    show(R);
                };
                const load = async files => {
                    const parts = [];
                    for (const f of files) {
                        try { parts.push(/\.(mobql|mql|sql|txt)$/i.test(f.name) ? await f.text() : emit(await fileTables(f), { mobius: true, noCreate: true, head: `-- Importé depuis ${f.name}` })); }
                        catch (err) { msg('err', `« ${f.name} » : ${err.message}`); return; }
                    }
                    src.value = parts.join('\n\n'); upd(); msg('info', 'Fichier chargé en MQL : relis le script puis clique sur Exécuter.');
                };
                $('mt-close').onclick = close;
                $('mt-run').onclick = runIt;
                $('mt-ex').onclick = () => { src.value = EXAMPLE; upd(); };
                $('mt-clear').onclick = () => { src.value = ''; upd(); };
                $('mt-file').onchange = ev => { load([...ev.target.files]); ev.target.value = ''; };
                                // Éditeur MQL : indentation intelligente, Tab et Maj+Tab (y compris sur une sélection).
                const indentUnit = '  ';
                const replaceSelection = (a, b, value, cursorStart, cursorEnd = cursorStart) => {
                    src.setRangeText(value, a, b, 'start');
                    src.setSelectionRange(cursorStart, cursorEnd);
                    upd();
                };
                src.addEventListener('keydown', ev => {
                    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); runIt(); return; }
                    if (ev.key !== 'Tab' && ev.key !== 'Enter') return;
                    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return;
                    const a = src.selectionStart, b = src.selectionEnd, value = src.value;
                    if (ev.key === 'Tab') {
                        ev.preventDefault();
                        const lineStart = value.lastIndexOf('\n', a - 1) + 1;
                        if (a === b && !ev.shiftKey) {
                            replaceSelection(a, b, indentUnit, a + indentUnit.length);
                            return;
                        }
                        const lastLine = value.lastIndexOf('\n', Math.max(a, b - 1)) + 1;
                        const stop = value.indexOf('\n', lastLine);
                        const lineEnd = stop === -1 ? value.length : stop;
                        const block = value.slice(lineStart, lineEnd);
                        const lines = block.split('\n');
                        const adjusted = lines.map(line => ev.shiftKey ? line.replace(/^(?: {1,2}|\t)/, '') : indentUnit + line).join('\n');
                        replaceSelection(lineStart, lineEnd, adjusted, lineStart, lineStart + adjusted.length);
                        return;
                    }
                    ev.preventDefault();
                    const before = value.slice(value.lastIndexOf('\n', a - 1) + 1, a);
                    const leading = (before.match(/^[ \t]*/) || [''])[0];
                    const opens = /(?:\(|,)\s*$/.test(before) || /\b(?:CREATE\s+(?:TABLE|CARD)|INSERT\s+INTO|UPDATE|SELECT|SET|VALUES|WHERE|ORDER\s+BY|from|to|with|and)\s*$/i.test(before);
                    const closes = /^\s*\)/.test(value.slice(b));
                    const indent = leading + (opens ? indentUnit : '');
                    const extra = opens && closes ? '\n' + leading : '';
                    replaceSelection(a, b, '\n' + indent + extra, a + 1 + indent.length);
                });
                const ac = $('mt-ac');
                const names = before => { const l = [], re = /createLink\s*:\s*\(?\s*name\s*[:=]\s*["«“'‘]([^"»”'’]+)["»”'’]/gi; let m; while ((m = re.exec(before))) l.push(m[1]); (currentCard.relationTypes || []).forEach(r => l.push(r.name)); return [...new Set(l)]; };
                const pre = $('mt-hl');
                const upd = () => {
                    const p = src.selectionStart, v = src.value, before = v.slice(0, p), line = before.slice(before.lastIndexOf('\n') + 1);
                    const m = line.match(/^\s*(?:newLink|link)\s*:\s*\(?\s*typeLink\s*[:=]\s*(["«“'‘]?)([^"»”'’,;)]*)$/i);
                    const list = m ? names(before).filter(n => n.toLowerCase().includes(m[2].toLowerCase())) : [];
                    if (!list.length) { ac.classList.add('hidden'); pre.innerHTML = hl(v); pre.scrollTop = src.scrollTop; return; }
                    pre.innerHTML = hl(before, false) + '<span id="mt-caret"></span>' + hl(v.slice(p));
                    ac.innerHTML = list.map(n => `<button type="button" data-n="${e(n)}" class="px-2 py-1 rounded-lg bg-[#5246EE]/10 text-[#5246EE] font-semibold">${e(n)}</button>`).join('');
                    ac.classList.remove('hidden'); ac._c = { start: p - m[2].length, end: p, q: m[1] };
                    const c = pre.querySelector('#mt-caret');
                    ac.style.left = Math.max(4, Math.min(c.offsetLeft, src.clientWidth - ac.offsetWidth - 8)) + 'px';
                    ac.style.top = (c.offsetTop - src.scrollTop + 24) + 'px';
                    pre.scrollTop = src.scrollTop;
                };
                src.addEventListener('scroll', () => { pre.scrollTop = src.scrollTop; pre.scrollLeft = src.scrollLeft; });
                const pick = n => { const c = ac._c; if (!c) return; const op = c.q || '"'; src.setRangeText((c.q ? '' : op) + n + (CL[op] || '"'), c.start, c.end, 'end'); ac.classList.add('hidden'); src.focus(); upd(); };
                ac.addEventListener('mousedown', ev => { const b = ev.target.closest('button'); if (b) { ev.preventDefault(); pick(b.dataset.n); } });
                ['input', 'click', 'keyup'].forEach(t => src.addEventListener(t, upd));
                src.addEventListener('keydown', ev => { if (ev.key === 'Tab' && !ac.classList.contains('hidden') && ac.firstChild) { ev.preventDefault(); pick(ac.firstChild.dataset.n); } });
                const dz = $('mt-dz'), isF = ev => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
                const dr = $('mt-drop');
                dr.addEventListener('dragover', ev => { if (isF(ev)) { ev.preventDefault(); dz.classList.remove('hidden'); } });
                dr.addEventListener('dragleave', ev => { if (!dr.contains(ev.relatedTarget)) dz.classList.add('hidden'); });
                dr.addEventListener('drop', ev => { if (!isF(ev)) return; ev.preventDefault(); dz.classList.add('hidden'); load([...ev.dataTransfer.files]); });
                keyH = ev => { if (ev.key === 'Escape' && !document.querySelector('.fixed.z-\\[100\\]')) close(); };
                document.addEventListener('keydown', keyH);
                src.focus(); upd();
            }
            return { open, close, run, runAll, tok, split, toCards, emit, fileTables, fileToCards, isTabularJson };
        })();

/* MOBIUS — logique de l'arborescence (editor + map). Les gardes MOBIUS_TREE_HOST ne s'activent que dans map. */
function treeStoreUI() { try { sessionStorage.setItem(treeKey(), JSON.stringify({ exp: [...treeExpanded], sel: treeSelectedId })); } catch (e) {} }

function treeLoadUI() {
            try { const s = JSON.parse(sessionStorage.getItem(treeKey()) || 'null'); if (s) { (s.exp || []).forEach(i => treeExpanded.add(i)); treeSelectedId = s.sel || null; } } catch (e) {}
            (treeAncestorIds(projectData.tree, cardId) || []).forEach(i => treeExpanded.add(i));
        }

function treeAncestorIds(list, id, acc = []) {
            for (const it of list) {
                if (it.id === id) return acc;
                if (it.children) { const r = treeAncestorIds(it.children, id, [...acc, it.id]); if (r) return r; }
            }
            return null;
        }

function locateTreeItem(list, id) {
            for (let i = 0; i < list.length; i++) {
                if (list[i].id === id) return { list, index: i, item: list[i] };
                if (list[i].children) { const f = locateTreeItem(list[i].children, id); if (f) return f; }
            }
            return null;
        }

function findTreeItem(list, id) { const l = locateTreeItem(list, id); return l ? l.item : null; }

function treeParentOf(list, id, parent = null) {
            for (const it of list) {
                if (it.id === id) return parent;
                if (it.children) { const f = treeParentOf(it.children, id, it); if (f !== undefined) return f; }
            }
            return undefined;
        }

function refreshTree() { renderTreeSidebarContent(); renderBreadcrumb(); saveProjectTree(); }

function treeInsert(item, t) {
            const root = projectData.tree;
            if (!t) { root.push(item); return; }
            if (t.folderId !== undefined) {
                const f = t.folderId && findTreeItem(root, t.folderId);
                if (f && f.type === 'folder') { (f.children ||= []).push(item); treeExpanded.add(f.id); } else root.push(item);
                return;
            }
            const loc = t.id && locateTreeItem(root, t.id);
            if (!loc) { root.push(item); return; }
            if (t.pos === 'inside' && loc.item.type === 'folder') { (loc.item.children ||= []).push(item); treeExpanded.add(loc.item.id); return; }
            loc.list.splice(loc.index + (t.pos === 'before' ? 0 : 1), 0, item);
        }

async function treeRename(id) {
            if (!requireEdit()) return;
            const it = findTreeItem(projectData.tree, id); if (!it) return;
            const name = await treeAsk('Nouveau nom :', 'Nom', it.name);
            if (!name || name === it.name) return;
            it.name = name;
            if (it.id === currentCard.id) currentCard.name = name;
            refreshTree(); showToast('Renommé.');
        }

function treeMoveStep(id, dir) {
            if (!requireEdit()) return;
            const loc = locateTreeItem(projectData.tree, id); if (!loc) return;
            const j = loc.index + dir;
            if (j < 0 || j >= loc.list.length) return;
            [loc.list[loc.index], loc.list[j]] = [loc.list[j], loc.list[loc.index]];
            refreshTree();
        }

function treeMoveTo(id, t) {
            const root = projectData.tree;
            const loc = locateTreeItem(root, id); if (!loc) return;
            if (t.id === id) return;
            if (t.id && treeContainsId(loc.item, t.id)) { showToast("Impossible de déplacer un dossier dans lui-même."); return; }
            const moved = []; (function c(it) { if (it.type === 'card') moved.push(it.id); (it.children || []).forEach(c); })(loc.item);
            const before = new Map(moved.map(i => [i, centralsOf(i).filter(x => x.mode === 'folder').map(x => x.id)]));
            const rootSnap = root.slice(), snap = new Map();
            (function s(l) { l.forEach(i => { if (i.children) { snap.set(i.id, i.children.slice()); s(i.children); } }); })(root);
            loc.list.splice(loc.index, 1);
            treeInsert(loc.item, t.id ? t : null);
            const lost = [];
            moved.forEach(i => { const now = new Set(centralsOf(i).map(x => x.id)); before.get(i).forEach(cid => { if (!now.has(cid)) lost.push({ i, cid }); }); });
            if (lost.length) {
                const cn = [...new Set(lost.map(l => (findTreeItem(root, l.cid) || {}).name))].join(', ');
                const kn = [...new Set(lost.map(l => (findTreeItem(root, l.i) || {}).name))].join(', ');
                if (!confirm(`« ${kn} » ne sera plus liée à la centrale « ${cn} » (ses liens avec les autres cartes seront perdus). Continuer ?`)) {
                    root.splice(0, root.length, ...rootSnap);
                    (function r(l) { l.forEach(i => { if (i.children) { i.children.splice(0, i.children.length, ...(snap.get(i.id) || [])); r(i.children); } }); })(root);
                    return refreshTree();
                }
            }
            refreshTree();
        }

function getTreePath(list, targetId, currentPath = []) {
            for (let item of list) {
                if (item.id === targetId) return [...currentPath, item.name];
                if (item.children) {
                    const found = getTreePath(item.children, targetId, [...currentPath, item.name]);
                    if (found) return found;
                }
            }
            return null;
        }

function treeDropTarget(e) {
            const row = e.target.closest('.tree-row');
            if (!row) return { id: null, pos: 'end', row: null };
            const r = row.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
            const pos = row.dataset.type === 'folder' ? (y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside') : (y < 0.5 ? 'before' : 'after');
            return { id: row.dataset.id, pos, row };
        }

function treeTopLevel(ids) {
            const set = new Set(ids);
            return ids.filter(id => {
                if (!findTreeItem(projectData.tree, id)) return false;
                let p = treeParentOf(projectData.tree, id);
                while (p) { if (set.has(p.id)) return false; p = treeParentOf(projectData.tree, p.id); }
                return true;
            });
        }

function treeSelAllowsCentral() {
    const ok = it => !it || ((it.type === 'card' || it.type === 'folder') && (it.children || []).every(ok));
    return [...treeMulti].every(id => ok(findTreeItem(projectData.tree, id)));
}

function treeSelCards() {
            const out = [], seen = new Set();
            const walk = it => { if (it.type === 'card' && !seen.has(it.id)) { seen.add(it.id); out.push(it.id); } (it.children || []).forEach(walk); };
            treeTopLevel([...treeMulti]).forEach(id => { const it = findTreeItem(projectData.tree, id); if (it) walk(it); });
            return out;
        }

function treeMultiPaint() {
            [...treeMulti].forEach(id => { if (!findTreeItem(projectData.tree, id)) treeMulti.delete(id); });
            document.querySelectorAll('#tree-sidebar-content .tree-row').forEach(r => r.classList.toggle('tree-multi', treeMulti.has(r.dataset.id)));
            treeSelBarUpdate();
        }

function treeMoveMany(ids, t) {
            if (!requireEdit()) return;
            const root = projectData.tree;
            const top = treeTopLevel(ids);
            if (!top.length) return;
            if (t.id && top.includes(t.id)) return;
            if (t.id && top.some(id => treeContainsId(findTreeItem(root, id), t.id))) { showToast("Impossible de déplacer un dossier dans lui-même."); return; }
            const order = []; (function w(l) { l.forEach(i => { order.push(i.id); if (i.children) w(i.children); }); })(root);
            top.sort((a, b) => order.indexOf(a) - order.indexOf(b));
            const items = top.map(id => findTreeItem(root, id));
            const moved = [];
            items.forEach(function c(it) { if (it.type === 'card') moved.push(it.id); (it.children || []).forEach(c); });
            const before = new Map(moved.map(i => [i, centralsOf(i).filter(x => x.mode === 'folder').map(x => x.id)]));
            const rootSnap = root.slice(), snap = new Map();
            (function s(l) { l.forEach(i => { if (i.children) { snap.set(i.id, i.children.slice()); s(i.children); } }); })(root);
            items.forEach(it => { const loc = locateTreeItem(root, it.id); if (loc) loc.list.splice(loc.index, 1); });
            let tt = t.id ? { id: t.id, pos: t.pos } : null;
            items.forEach(it => { treeInsert(it, tt); if (tt && tt.pos === 'after') tt = { id: it.id, pos: 'after' }; });
            const lost = [];
            moved.forEach(i => { const now = new Set(centralsOf(i).map(x => x.id)); before.get(i).forEach(cid => { if (!now.has(cid)) lost.push({ i, cid }); }); });
            if (lost.length) {
                const cn = [...new Set(lost.map(l => (findTreeItem(root, l.cid) || {}).name))].join(', ');
                const kn = [...new Set(lost.map(l => (findTreeItem(root, l.i) || {}).name))].join(', ');
                if (!confirm('« ' + kn + ' » ne sera plus liée à la centrale « ' + cn + ' » (ses liens avec les autres cartes seront perdus). Continuer ?')) {
                    root.splice(0, root.length, ...rootSnap);
                    (function r(l) { l.forEach(i => { if (i.children) { i.children.splice(0, i.children.length, ...(snap.get(i.id) || [])); r(i.children); } }); })(root);
                    return refreshTree();
                }
            }
            treeMulti.clear();
            refreshTree();
        }

async function treeCreate(type, t) {
            if (!requireEdit()) return;
            const label = { folder: 'dossier', txt: 'fichier .txt', card: 'carte', central: 'centrale' }[type];
            const name = await treeAsk(`Nom du ${label} :`, `Nom du ${label}`);
            if (!name) return;
            const item = { id: 'id_' + Date.now() + Math.random().toString(36).slice(2, 5), type, name, content: '' };
            if (type === 'folder') item.children = [];
            if (type === 'central') {   // centrale : toujours placée tout en haut
                const f = t.folderId && findTreeItem(projectData.tree, t.folderId);
                Object.assign(item, { mode: f ? 'folder' : 'root', folderId: f ? f.id : null, includeSub: false, cardIds: [], groups: [], links: {} });
                (f ? (f.children ||= []) : projectData.tree).unshift(item);
                if (f) treeExpanded.add(f.id);
                return refreshTree();
            }
            treeInsert(item, t);
            refreshTree();
        }

async function treeDelete(id) {
            if (!requireEdit()) return;
            const loc = locateTreeItem(projectData.tree, id); if (!loc) return;
            if (loc.item.id === cardId || treeContainsId(loc.item, cardId)) { showToast("Impossible de supprimer la carte actuellement ouverte (ni son dossier)."); return; }
            if(window.MOBIUS_TREE_HOST && Object.values(window.MobiusTreeHost?.badges||{}).some(d=>d && String(d.projectId)===String(projectId) && (String(loc.item.id)===String(d.docId)||treeContainsId(loc.item,d.docId)))){
                showToast('Ce document est ouvert dans Split : ferme-le avant de le supprimer.');return;
            }
            if (!await treeConfirm(`Supprimer « ${loc.item.name} » de l'arborescence ?`)) return;
            loc.list.splice(loc.index, 1);
            if (treeSelectedId === id || !findTreeItem(projectData.tree, treeSelectedId)) treeSelectedId = null;
            treeStoreUI(); refreshTree();
        }

async function treeMenuAction(a) {
            closeTreeMenu();
            const { targetId, dest } = treeMenuCtx || {};
            if(window.MOBIUS_TREE_HOST && (a==='open-left'||a==='open-right')){
                const it=findTreeItem(projectData.tree,targetId);window.MobiusTreeHost.open(it,a==='open-left'?'left':'right');return;
            }
            if (a.startsWith('new-')) return treeCreate(a.slice(4), { folderId: dest });
            if (a === 'import') { if (!requireEdit()) return; treeImportDest = { folderId: dest }; return document.getElementById('tree-file-input').click(); }
            if (a === 'centralize') {
                if (!treeSelAllowsCentral()) return;
                if (!requireEdit()) return;
                const ids = treeSelCards();
                const name = await treeAsk('Nom de la centrale :', 'Centrale', 'Centrale'); if (!name) return;
                treeMulti.clear();
                projectData.tree.unshift({ id: 'id_' + Date.now() + 'c', type: 'central', name, mode: 'cards', folderId: null, includeSub: false, cardIds: ids, groups: [], links: {} });
                return refreshTree();
            }
            if (a === 'delete-sel') return treeDeleteMany([...treeMulti]);
            if (!targetId) return;
            if (a === 'rename') return treeRename(targetId);
            if (a === 'up') return treeMoveStep(targetId, -1);
            if (a === 'down') return treeMoveStep(targetId, 1);
            if (a === 'delete') return treeDelete(targetId);
        }

async function treeDeleteMany(ids) {
            if (!requireEdit() || treeDeleting) return;
            treeDeleting = true;
            try {
                const items = treeTopLevel(ids).map(id => findTreeItem(projectData.tree, id)).filter(Boolean);
                const locked=window.MOBIUS_TREE_HOST?Object.values(window.MobiusTreeHost?.badges||{}).filter(d=>d&&String(d.projectId)===String(projectId)).map(d=>String(d.docId)):[];
                const blocked = items.filter(it => it.id === cardId || treeContainsId(it, cardId) || locked.some(id=>String(it.id)===id||treeContainsId(it,id)));
                const ok = items.filter(it => !blocked.includes(it));
                if (blocked.length) showToast("« " + blocked[0].name + " » contient l'élément actuellement ouvert : il n'est pas supprimé.");
                if (!ok.length) return;
                const label = ok.length === 1 ? '« ' + ok[0].name + ' »' : ok.length + ' éléments';
                if (!await treeConfirm('Supprimer ' + label + " de l'arborescence ?")) return;
                const gone = new Set();
                ok.forEach(it => {
                    (function w(x) { gone.add(x.id); (x.children || []).forEach(w); })(it);
                    const loc = locateTreeItem(projectData.tree, it.id);
                    if (loc) loc.list.splice(loc.index, 1);
                });
                gone.forEach(i => treeMulti.delete(i));
                
                if (!findTreeItem(projectData.tree, treeSelectedId)) treeSelectedId = null;
                treeStoreUI(); refreshTree();
            } finally { treeDeleting = false; }
        }

function renderTreeSidebarContent() {
            const container = document.getElementById('tree-sidebar-content');
            if (!projectId || !projectData) return;
            if (!Array.isArray(projectData.tree)) projectData.tree = [];
            if (!treeUIReady) { treeLoadUI(); treeUIReady = true; }
            if (!treeInteractive) { setupTreeInteractions(container); treeInteractive = true; }
            if (treeSelectedId && !findTreeItem(projectData.tree, treeSelectedId)) treeSelectedId = null;
            document.getElementById('tree-toolbar').classList.toggle('hidden', !canEdit());
            updateTreeIndicator();
            container.innerHTML = '';
            if (!projectData.tree.length) {
                container.innerHTML = `<div class="text-center py-10 text-slate-400">Arborescence vide.<br>Clic droit pour créer, ou glissez des fichiers ici.</div>`;
                return;
            }
            renderTreeList(projectData.tree, container);
            treeMultiPaint();
            if(window.MOBIUS_TREE_HOST)window.MobiusTreeHost?.updateBadges();
            lucide.createIcons();
        }

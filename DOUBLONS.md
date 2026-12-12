# Doublons « divergents » — à unifier à la main

Ces fonctions existent dans plusieurs pages avec le **même nom mais un code différent**. Je ne les ai pas fusionnées : choisir quelle version est la bonne est une décision de comportement, pas de mécanique. Quand les versions sont très proches (similarité élevée), l'une est souvent une version plus ancienne de l'autre.

| Fonction | Pages | Taille max | Similarité |
|---|---|---|---|
| `MT` | central, editor, map | 47 Ko | 86 % |
| `renderInspector` | map, plan | 7 Ko | 64 % |
| `setupTreeInteractions` | central, editor, map | 5 Ko | 84 % |
| `renderTree` | central, plan | 2 Ko | 37 % |
| `treeImport` | central, editor, map | 2 Ko | 93 % |
| `renderCollaboratorsList` | editor, map | 2 Ko | 95 % |
| `openTreeMenu` | central, editor, map | 2 Ko | 90 % |
| `renderTreeList` | central, editor, map | 2 Ko | 94 % |
| `dlg` | central, editor, map | 2 Ko | 98 % |
| `treeMoveMany` | central, editor, map | 1 Ko | 99 % |
| `saveCurrentMapState` | editor, map | 1 Ko | 87 % |
| `pdfToText` | central, editor, map | 1 Ko | 68 % |
| `treeMoveTo` | central, editor, map | 1 Ko | 93 % |
| `addCollaborator` | editor, map | 1 Ko | 86 % |
| `openExportPage` | central, map | 1 Ko | 84 % |
| `renderBreadcrumb` | central, editor, map | 1 Ko | 65 % |
| `treeDeleteMany` | central, editor, map | 1 Ko | 90 % |
| `docxToText` | central, editor, map | 1 Ko | 65 % |
| `downloadProject` | central, editor, map | 1 Ko | 84 % |
| `treeMenuAction` | central, editor, map | 1 Ko | 91 % |
| `fileToText` | central, editor, map | 981 o | 97 % |
| `renderTreeSidebarContent` | editor, map | 914 o | 96 % |
| `treeDelete` | central, editor, map | 842 o | 82 % |
| `treeCreate` | central, editor, map | 827 o | 87 % |
| `parseMobiusCard` | central, editor, map | 643 o | 88 % |
| `centralsOf` | central, editor, map | 626 o | 91 % |
| `treeInsert` | central, editor, map | 601 o | 90 % |
| `saveProjectTree` | editor, map | 566 o | 87 % |
| `notifyActivity` | editor, map | 545 o | 75 % |
| `recordHistory` | editor, map | 510 o | 63 % |

## Déjà fait
- `assets/common.js` : 45 définitions identiques réparties dans central, dashboard, editor et map.
- `assets/converters.js` : le module d'import `MT` (60 Ko), partagé par central et map. Editor a une version plus ancienne (43 Ko) que j'ai laissée telle quelle.
- `assets/i18n.js` : traductions (fait avant).
- `assets/tree.js` : 23 fonctions de l'arborescence, partagées par editor et map.

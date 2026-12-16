# Bond Editing

Structures are defined by the bonds between atoms. Chemists need to draw bonds of many types (single, double, triple, aromatic, stereo, dative, query, hydrogen), build carbon chains quickly, and change bond type or geometry after the fact.

Spec: [openspec/specs/bond-editing/spec.md](../../openspec/specs/bond-editing/spec.md)

## Limitations

- This is a **molecules-mode** feature. In macromolecules mode only single (covalent) and hydrogen bonds connect monomers, via a dedicated bond flow (see [macromolecules](./macromolecules.md)).
- Bonds inside an abbreviated group / functional group cannot be edited until the abbreviation is removed.
- A bond crossing override persists in KET. Other formats omit the override and use automatic crossing order.
- The editor finds the crossing gaps on each redraw. When bonds cross, the pass also needs the KET bond order, which copies the structure. The pass keeps that order until the topology changes, so the steps of a drag do not copy the structure. A bond that did not move keeps its drawn pieces until a gap end moves more than 0.001 B, because each drag step changes B a little. Supported back bonds draw in pieces, while unsupported bond types keep their existing drawing.

## Related

- Engine: [editor-engine](../modules/editor-engine.md) · Model: [domain.md](../domain.md) (Bond)
- See also: [atom-editing](./atom-editing.md), [stereochemistry](./stereochemistry.md)

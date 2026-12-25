# Bond Editing Specification

## Purpose

Structures are defined by the bonds between atoms. Chemists need to draw bonds of many types (single, double, triple, aromatic, stereo, dative, query, hydrogen), build carbon chains quickly, and change bond type or geometry after the fact.

## Requirements

Drawing a bond creates any missing endpoint atoms and keeps hydrogen counts consistent; changing a bond type updates the model and rendering atomically.

### Requirement: Drawing a bond on empty canvas

The system SHALL ensure that a bond of that type is created together with its two endpoint atoms (carbon by default) and appropriate implicit hydrogens.

#### Scenario: Drawing a bond on empty canvas

- **WHEN** the user selects a bond type and clicks empty canvas
- **THEN** a bond of that type is created together with its two endpoint atoms (carbon by default) and appropriate implicit hydrogens

### Requirement: Adding a bond to an existing atom

The system SHALL ensure that a bond of that type is added to the atom at a 120° angle, creating a new endpoint atom.

#### Scenario: Adding a bond to an existing atom

- **WHEN** the user clicks an existing atom with a bond type selected
- **THEN** a bond of that type is added to the atom at a 120° angle, creating a new endpoint atom

### Requirement: Cycling bond type

The system SHALL ensure that the bond type cycles Single → Double → Triple → Single on each click.

#### Scenario: Cycling bond type

- **WHEN** the user clicks an existing single bond with the _Single Bond_ or _Chain_ tool repeatedly
- **THEN** the bond type cycles Single → Double → Triple → Single on each click

### Requirement: Flipping stereo/dative direction

The system SHALL ensure that the bond's direction is reversed.

#### Scenario: Flipping stereo/dative direction

- **WHEN** the user clicks an existing stereo or dative bond
- **THEN** the bond's direction is reversed

### Requirement: Choosing a crossing bond

The system SHALL let the user set a bond's Crossing value to Automatic, Front, or Back.
The system SHALL omit the Crossing value for haptic bonds.

#### Scenario: Set the crossing value

- **WHEN** the user opens Bond Properties for a non-haptic bond
- **THEN** the dialog shows Automatic, Front, and Back values, and saves the selected value with the bond

#### Scenario: Preserve the crossing value in KET

- **WHEN** the user saves and reopens a KET structure with a Front or Back crossing value
- **THEN** the bond retains that value
- **AND** other structure formats omit the crossing value

#### Scenario: Draw the back bond with a gap

- **WHEN** two drawn bonds cross at an interior point and share no atom
- **THEN** the editor draws the back bond with a gap around the front bond: the bond with the higher Crossing value is in front, then the haptic rule, then the later bond in KET order
- **AND** a wedge, hashed, wavy, bold, dative, hydrogen, or query bond other than Any keeps its drawing when it is the back bond

## User interaction

- **Bond tool** — open the _Bond tool_ drop-down to pick a bond type, then click empty canvas to draw a standalone bond, or click an atom to attach a bond at a 120° angle.
- **Drag to set angle** — click an atom and drag to place the bond at a manually chosen angle.
- **Chain tool** — the _Chain tool_ draws consecutive single bonds (a zig-zag chain) by dragging.
- **Change type** — click an existing bond to change it to the currently selected type; clicking with the _Single Bond_ or _Chain_ tool cycles Single → Double → Triple → Single.
- **Direction** — clicking a drawn stereo or dative bond flips its direction.
- **Bond Properties dialog** — double-click a bond (or press `/`) to edit type, topology, reacting-center, and crossing properties.

## Guarantees

- Endpoint atoms and implicit hydrogen counts stay consistent with bond additions, removals, and type changes.
- Each bond edit is one atomic entry in the undo history (see [undo-redo](../undo-redo/spec.md)).

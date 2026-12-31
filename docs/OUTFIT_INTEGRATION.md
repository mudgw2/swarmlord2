# SwarmLord II - Outfit Integration

## Purpose

This document records the established outfit integration method for
SwarmLord II. It is the reference for future character clothing, armor,
robes and other wearable equipment.

The primary objective is to preserve original supplied 3D assets while
handling character-body visibility and outfit animation at runtime.

The Elf Male + Peasant outfit integration is the first verified
implementation of this approach.

---

## 1. Non-Negotiable Asset Preservation Rules

Supplied outfit models are authoritative assets.

Do not:
- Scale the supplied outfit model.
- Reposition or offset the supplied outfit model.
- Refit its geometry to the character.
- Modify its mesh geometry.
- Change its skin weights.
- Rebind or replace its skeleton.
- Modify its bind matrices or authored transforms.
- Re-skin the outfit to another character.
- Apply corrective transformations to make it fit.

Load and use the outfit as authored.

The outfit must retain its original geometry, rig, transforms,
materials, skin weights and animation compatibility.

Character-body visibility must be handled independently of the outfit.

Original source assets must remain available and unchanged.

Runtime model assets belong under:

public/assets/models/

model_samples/ is for staging and reference only.

Never use /backups/ as a working directory. Archived source assets
may be inspected, but working copies and generated runtime assets
must be kept outside /backups/.

---

## 2. Verified Implementation: Elf Male + Peasant

### Character asset

Runtime model:

public/assets/models/races/Elf_Male_Modular.glb

Important character meshes:

- Elf_Male_Body
- Elf_Male_Eyes
- Elf_Male_Hair
- Elf_Male_Head
- Elf_Male_Horns

The head, eyes, hair and horns are independent meshes.

Elf_Male_Body is a combined skinned mesh containing:
- Torso
- Both arms
- Both hands
- Pelvis and lower-body region
- Both legs
- Both feet

Hiding Elf_Male_Body entirely therefore removes the torso and arms
as well as the legs.

### Outfit asset

Runtime model:

public/assets/models/outfits/Elf_Male_Peasant_Master.glb

This is the original supplied Peasant outfit model.

It is loaded independently and used without modifying its authored
geometry, skeleton, skin weights, transforms or bind matrices.

### Desired appearance while equipped

- Torso: visible.
- Arms: visible.
- Hands: visible.
- Head: visible.
- Eyes: visible.
- Hair: visible.
- Horns: visible.
- Legs: hidden beneath the outfit.
- Feet: hidden beneath the outfit.

The outfit supplies the clothed lower-body silhouette.

---

## 3. Combined Body Mesh Separation

### Problem

The Elf character has a single skinned body mesh containing both
upper-body and lower-body geometry.

Simply hiding the entire mesh removes too much of the character.
Simply showing it exposes the original legs beneath the clothing.

### Verified solution

Create a separate runtime rendering geometry for the upper body.

Do not modify the original GLB or its source geometry.

The process is:

1. Locate Elf_Male_Body.
2. Read its original skinIndex and skinWeight attributes.
3. Inspect the character skeleton.
4. Identify leg bones by their names.
5. Calculate each vertex's total influence from leg bones.
6. Examine the leg influence of each triangle.
7. Exclude triangles identified as belonging to the legs.
8. Retain the remaining triangles as upper-body geometry.
9. Clone the original geometry and assign the filtered index.
10. Preserve the original geometry attributes, including positions,
    normals, UVs, skin indices, skin weights and vertex colors.
11. Create a runtime SkinnedMesh rendering copy.
12. Keep the original character skeleton and animation relationship.

The resulting runtime mesh is named:

Elf_Male_Body_UpperBody

### Bone identification

The verified Elf skeleton includes leg bones such as:

- thigh_l / thigh_r
- calf_l / calf_r
- foot_l / foot_r
- ball_l / ball_r
- ball_leaf_l / ball_leaf_r

The implementation identifies leg bones using the prefixes:

thigh
calf
foot
ball

Do not assume other character skeletons use these exact names.
Inspect each new character skeleton before applying the same logic.

### Triangle classification

The current implementation calculates the total leg-bone influence
for each vertex from its four skin influences.

A triangle is excluded when:
- All three vertices have leg influence of at least 0.40; or
- Its average leg influence is at least 0.68.

These are the currently verified Elf implementation thresholds.
They are not universal values for every character model.

Different skeletons and mesh weighting may require different
classification rules or thresholds.

Do not modify original skin weights to achieve separation.

### Runtime visibility

When the outfit is equipped:

- Hide the original Elf_Male_Body mesh.
- Display Elf_Male_Body_UpperBody.
- Keep the original character head and other modular meshes visible.
- Load the supplied outfit independently.

The upper-body rendering copy must continue following the original
character skeleton and animations.

When the outfit is unequipped:

- Remove the runtime upper-body copy.
- Dispose of its derived geometry.
- Remove the outfit.
- Restore the original Elf_Male_Body visibility.

The original character body remains intact throughout this process.

---

## 4. Animation Handling

The character and outfit may have separate skeletons and animation
mixers.

The outfit must not be forcibly rebound to the character skeleton.

The verified implementation:
- Keeps the original outfit skinning.
- Uses a separate AnimationMixer for the outfit.
- Synchronizes the appropriate animation actions.
- Updates the outfit mixer during the animation update loop.

Any future changes must preserve the outfit's authored rig and
skinning.

Test idle, walking and running animations after every integration.

---

## 5. New Outfit Integration Checklist

For every new outfit:

### A. Inspect the source asset

Determine:
- Model filename and format.
- Intended race and character gender.
- Mesh names and hierarchy.
- Whether the outfit has its own skeleton.
- Bone names and hierarchy.
- Skin weights and vertex influences.
- Material and texture dependencies.
- Whether animations are included or supplied separately.
- Whether the model contains multiple clothing pieces.

Never assume the new outfit has the same structure as Peasant.

### B. Inspect the character compatibility

Determine:
- Whether the outfit was authored for the character's skeleton.
- Whether the outfit already has compatible skinning.
- Whether the character body uses separate meshes or a combined mesh.
- Which body regions must remain visible.
- Which body regions must be hidden.
- Whether any body geometry would visibly intersect the outfit.

Do not solve compatibility problems by modifying the original outfit.

### C. Integrate and test

- Keep the original source asset unchanged.
- Create working copies outside /backups/.
- Put usable runtime models under public/assets/models/.
- Load the outfit independently.
- Configure character-body visibility.
- Verify skeleton and animation behavior.
- Test idle, walking and running.
- Test equip and unequip repeatedly.
- Check for visible body intersections or exposed body geometry.

Record any outfit-specific requirements in this document.

---

## 6. Future Admin Items Tab

A future admin interface should provide an Items tab listing available
outfits and their configuration.

The proposed interface may include:

- Outfit name.
- Runtime model path.
- Character race compatibility.
- Character gender compatibility.
- Enabled/disabled state.
- Preview.
- Body-part visibility settings.

Potential body visibility settings:

- Head
- Hair
- Eyes
- Horns
- Torso
- Arms
- Hands
- Pelvis
- Legs
- Feet

Checkboxes can directly control visibility when the character model
has independently addressable meshes.

However, combined skinned meshes require more advanced handling.

For those models, the item configuration must be able to specify
a body-separation strategy, such as:
- Bone-influence-based triangle filtering.
- A predefined derived body mesh.
- Another verified model-specific visibility method.

The Peasant implementation demonstrates bone-influence-based
separation for a combined body mesh.

Do not assume a checkbox alone can hide a body region that is part
of a combined mesh.

### Suggested future item configuration

An outfit definition should eventually support fields conceptually
similar to:

- id
- name
- model
- compatible races
- compatible genders
- visible body parts
- hidden body parts
- body separation method
- separation settings
- animation compatibility
- enabled

The actual data format and admin interface should be designed after
additional outfits have been inspected and tested.

Avoid building a complex generic system before the requirements
are understood.

---

## 7. Next Validation Target

The next integration should use a different outfit from the Peasant
model to determine how reusable the current implementation is.

The archived Quaternius exports include additional outfit sources,
including:

- Male_Ranger
- Female_Ranger
- Male_Peasant
- Female_Peasant

These are source references only.

Inspect the Male_Ranger source first as the next candidate.

Do not modify files inside /backups/.
Create any working copy outside that directory.

The purpose of this next test is to establish:
- Whether the outfit uses a compatible rig.
- Whether its mesh structure differs from Peasant.
- Which character body parts should remain visible.
- Whether the existing runtime body-separation method can be reused.
- Whether outfit-specific configuration is needed.

Do not assume the Peasant visibility settings will work for Ranger.

---

## 8. Verified Results

The Elf Male + Peasant implementation has been visually tested.

Confirmed:
- Original Elf head and modular parts remain visible.
- Torso remains visible.
- Arms and hands remain visible.
- Original legs are not rendered beneath the outfit.
- The outfit remains unchanged.
- Character animation continues working.
- Outfit animation continues working.
- Unequipping restores the complete original Elf body.

This implementation is the reference example for future outfit work.

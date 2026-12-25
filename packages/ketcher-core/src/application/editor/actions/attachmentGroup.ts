import type { ReStruct } from 'application/render';
import type { AttachmentGroup } from 'domain/entities/attachmentGroup';
import type { Pool } from 'domain/entities/pool';
import {
  AttachmentGroupAdd,
  AttachmentGroupDelete,
  BondDelete,
  CalcImplicitH,
} from '../operations';
import { Action } from './action';
import { fromFragmentSplit } from './fragment';

export function fromAttachmentGroupAddition(
  restruct: ReStruct,
  atomIds: number[],
): Action {
  const action = new Action();
  action.addOp(new AttachmentGroupAdd({ atomIds }).perform(restruct));
  return action;
}

export function fromAttachmentGroupsAddition(
  restruct: ReStruct,
  attachmentGroups: Pool<AttachmentGroup>,
  atomIdMap: Map<number, number>,
): [Action, number[]] {
  const action = new Action();
  const addedAttachmentGroupIds: number[] = [];

  attachmentGroups.forEach((attachmentGroup, attachmentGroupId) => {
    const atomIds = attachmentGroup.atomIds
      .map((atomId) => atomIdMap.get(atomId))
      .filter((atomId): atomId is number => atomId !== undefined);
    const operation = new AttachmentGroupAdd({ atomIds });
    action.addOp(operation.perform(restruct));

    const addedAttachmentGroupId = operation.data.id;
    if (addedAttachmentGroupId === null) return;
    atomIdMap.set(attachmentGroupId, addedAttachmentGroupId);
    addedAttachmentGroupIds.push(addedAttachmentGroupId);
  });

  return [action, addedAttachmentGroupIds];
}

export function fromAttachmentGroupDeletion(
  restruct: ReStruct,
  attachmentGroupId: number,
): Action {
  let action = new Action();
  const atomIds = new Set<number>();
  const fragmentIds = new Set<number>();

  restruct.molecule.getConnectedBondIds(attachmentGroupId).forEach((bondId) => {
    const bond = restruct.molecule.bonds.get(bondId);
    if (!bond) return;

    const fragmentId = restruct.molecule.getBondFragment(bondId);
    if (fragmentId !== undefined) {
      fragmentIds.add(fragmentId);
    }
    [bond.begin, bond.end].forEach((endpointId) => {
      if (restruct.molecule.atoms.has(endpointId)) {
        atomIds.add(endpointId);
      }
    });
    action.addOp(new BondDelete(bondId));
  });
  action.addOp(new AttachmentGroupDelete(attachmentGroupId));
  action = action.perform(restruct);

  if (atomIds.size > 0) {
    action.addOp(new CalcImplicitH([...atomIds]).perform(restruct));
  }

  fragmentIds.forEach((fragmentId) => {
    action = fromFragmentSplit(restruct, fragmentId).mergeWith(action);
  });

  return action;
}

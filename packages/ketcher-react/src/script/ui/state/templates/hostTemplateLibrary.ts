import {
  type SdfItem,
  type TemplateLibraryController,
  type TemplateLibraryTemplate,
  KetSerializer,
} from 'ketcher-core';
import type { Dispatch } from 'redux';
import { openDialog } from '../modal';

export const USER_TEMPLATES_GROUP = 'User Templates';

export function isUserTemplate(template: SdfItem): boolean {
  return template.props.group === USER_TEMPLATES_GROUP;
}

/**
 * Loads the bundled templates and the user templates. While the host has
 * replaced the bundled templates, the Template Library keeps the host
 * templates and stores the bundled ones for a later restore.
 */
export function initBundledLib(bundledLib: SdfItem[], userLib: SdfItem[]) {
  return {
    type: 'TMPL_INIT_BUNDLED',
    data: { bundledLib, userLib },
  };
}

/**
 * Shows the host templates in place of the bundled templates, or the bundled
 * templates again when `hostLib` is null. The user templates stay.
 */
export function setHostLib(hostLib: SdfItem[] | null) {
  return {
    type: 'TMPL_SET_HOST_LIB',
    data: { hostLib },
  };
}

function toLibraryItem(
  template: TemplateLibraryTemplate,
  ketSerializer: KetSerializer,
): SdfItem {
  const { name, group, ket } = template;
  if (group === USER_TEMPLATES_GROUP) {
    throw new Error(
      `Template "${name}" cannot use the ${USER_TEMPLATES_GROUP} group`,
    );
  }

  try {
    const struct = ketSerializer.deserialize(ket);
    struct.name = name;
    // No preview identity is registered, so the Template Library draws the
    // template like a user template.
    return { struct, props: { group } };
  } catch (error) {
    throw new Error(`Template "${name}" has a KET string that cannot be read`, {
      cause: error,
    });
  }
}

export function createTemplateLibraryController(
  dispatch: Dispatch,
): TemplateLibraryController {
  return {
    async open() {
      dispatch({
        type: 'TMPL_CHANGE_GROUP',
        data: { group: USER_TEMPLATES_GROUP, selected: null },
      });
      // The modal promise rejects when the user closes the dialog. Opening
      // the library is complete in both cases.
      await openDialog(dispatch, 'templates', { tab: 0 }).catch(
        () => undefined,
      );
    },
    async replace(templates) {
      const ketSerializer = new KetSerializer();
      const hostLib = templates.map((template) =>
        toLibraryItem(template, ketSerializer),
      );
      dispatch(setHostLib(hostLib));
    },
    async restore() {
      dispatch(setHostLib(null));
    },
  };
}

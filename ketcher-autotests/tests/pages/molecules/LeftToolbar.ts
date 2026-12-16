import { Page, Locator } from '@playwright/test';
import { RGroupType } from '../constants/rGroupSelectionTool/Constants';
import { ArrowTool } from '../constants/arrowSelectionTool/Constants';
import { ReactionMappingType } from '../constants/reactionMappingTool/Constants';
import { ShapeType } from '../constants/shapeSelectionTool/Constants';

type LeftToolbarLocators = {
  chainButton: Locator;
  stereochemistryButton: Locator;
  chargePlusButton: Locator;
  chargeMinusButton: Locator;
  sGroupButton: Locator;
  rGroupToolsButton: Locator;
  createMonomerButton: Locator;
  reactionPlusToolButton: Locator;
  arrowToolsButton: Locator;
  reactionMappingToolsButton: Locator;
  shapeToolsButton: Locator;
  addTextButton: Locator;
  addImageButton: Locator;
};

export const LeftToolbar = (page: Page) => {
  const locators: LeftToolbarLocators = {
    chainButton: page.getByTestId('chain'),
    stereochemistryButton: page.getByTestId('enhanced-stereo'),
    chargePlusButton: page.getByTestId('charge-plus'),
    chargeMinusButton: page.getByTestId('charge-minus'),
    sGroupButton: page.getByTestId('sgroup'),
    rGroupToolsButton: page.getByTestId('rgroup-drop-down-button'),
    createMonomerButton: page.getByTestId('create-monomer'),
    reactionPlusToolButton: page.getByTestId('reaction-plus'),
    arrowToolsButton: page.getByTestId('arrows-drop-down-button'),
    reactionMappingToolsButton: page.getByTestId(
      'reaction-mapping-tools-drop-down-button',
    ),
    shapeToolsButton: page.getByTestId('shapes-drop-down-button'),
    addTextButton: page.getByTestId('text'),
    addImageButton: page.getByTestId('images'),
  };

  const dropdown = page.getByTestId('multi-tool-dropdown');
  const dropdownActionTimeout = 5000;
  const maxDropdownAttempts = 5;

  // The editor closes an open dropdown on a debounced update after a canvas
  // change, and the expand icon toggles a dropdown closed while another menu is
  // open. So reopen the dropdown until it stays open for the option click.
  const retryDropdownAction = async (action: () => Promise<void>) => {
    let lastError: unknown;
    for (let attempt = 0; attempt < maxDropdownAttempts; attempt++) {
      try {
        await action();
        return;
      } catch (error) {
        lastError = error;
        console.warn('Toolbar dropdown closed before the action, retrying...');
      }
    }
    throw new Error(
      `Toolbar dropdown action failed after ${maxDropdownAttempts} attempts.`,
      { cause: lastError },
    );
  };

  const openDropdown = async (toolButton: Locator) => {
    if (!(await dropdown.isVisible())) {
      await toolButton
        .getByTestId('dropdown-expand')
        .click({ timeout: dropdownActionTimeout });
    }
    await dropdown.waitFor({
      state: 'visible',
      timeout: dropdownActionTimeout,
    });
  };

  const expandDropdown = async (toolButton: Locator) => {
    await retryDropdownAction(() => openDropdown(toolButton));
  };

  const selectDropdownOption = async (toolButton: Locator, option: string) => {
    await retryDropdownAction(async () => {
      await openDropdown(toolButton);
      await dropdown
        .getByTestId(option)
        .click({ timeout: dropdownActionTimeout });
    });
  };

  return {
    ...locators,

    async chain() {
      await locators.chainButton.click();
    },

    async stereochemistry() {
      await locators.stereochemistryButton.click();
    },

    async chargePlus() {
      await locators.chargePlusButton.click();
    },

    async chargeMinus() {
      await locators.chargeMinusButton.click();
    },

    async sGroup() {
      await locators.sGroupButton.click();
    },

    async expandRGroupToolsDropdown() {
      const rGroupToolbar = page.getByTestId('multi-tool-dropdown');

      try {
        await this.reactionPlusTool();
        await locators.rGroupToolsButton.click({ force: true });
        await page.waitForTimeout(100);
        await locators.rGroupToolsButton.click({ force: true });
        await rGroupToolbar.waitFor({ state: 'visible', timeout: 5000 });
      } catch (_error) {
        console.warn(
          "R-Group Tools Section didn't appeared after click in 5 seconds, trying alternative way...",
        );
        await locators.rGroupToolsButton.getByTestId('dropdown-expand').click();
        await rGroupToolbar.waitFor({ state: 'visible', timeout: 5000 });
      }
    },

    async selectRGroupTool(rGroupType: RGroupType = RGroupType.RGroupLabel) {
      await this.expandRGroupToolsDropdown();
      await page.getByTestId(rGroupType).first().click();
    },

    async createMonomer() {
      await locators.createMonomerButton.click();
    },

    async reactionPlusTool() {
      await locators.reactionPlusToolButton.click();
    },

    async expandArrowToolsDropdown() {
      const arrowToolbar = page.getByTestId('multi-tool-dropdown');

      try {
        await this.reactionPlusTool();
        await locators.arrowToolsButton.click();
        await page.waitForTimeout(100);
        await locators.arrowToolsButton.click();
        await arrowToolbar.waitFor({ state: 'visible', timeout: 5000 });
      } catch (_error) {
        console.warn(
          "Arrow Tools Section didn't appeared after click in 5 seconds, trying alternative way...",
        );
        await locators.arrowToolsButton
          .getByTestId('dropdown-expand')
          .click({ force: true });
        await arrowToolbar.waitFor({ state: 'visible', timeout: 5000 });
      }
    },

    async selectArrowTool(arrowType: ArrowTool = ArrowTool.ArrowOpenAngle) {
      await this.expandArrowToolsDropdown();
      await page.getByTestId(arrowType).first().click();
    },

    async expandReactionMappingToolsDropdown() {
      await expandDropdown(locators.reactionMappingToolsButton);
    },

    async selectReactionMappingTool(
      reactionMappingType: ReactionMappingType = ReactionMappingType.ReactionMapping,
    ) {
      await selectDropdownOption(
        locators.reactionMappingToolsButton,
        reactionMappingType,
      );
    },

    async expandShapeToolsDropdown() {
      await expandDropdown(locators.shapeToolsButton);
    },

    async selectShapeTool(shapeType: ShapeType) {
      await selectDropdownOption(locators.shapeToolsButton, shapeType);
    },

    async text() {
      await locators.addTextButton.click();
    },

    async image() {
      await locators.addImageButton.click();
    },
  };
};

export type LeftToolbarType = ReturnType<typeof LeftToolbar>;

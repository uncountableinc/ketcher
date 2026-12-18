import { expect, test } from '@fixtures';
import { LeftToolbar } from '@tests/pages/molecules/LeftToolbar';
import {
  waitForPageInit,
  takeMultitoolDropdownScreenshot,
  takeLeftToolbarScreenshot,
} from '@utils';

test.describe('Reaction Tools', () => {
  test.beforeEach(async ({ page }) => {
    await waitForPageInit(page);
  });

  test('Icons for Plus Tool', async ({ page }) => {
    await LeftToolbar(page).reactionPlusTool();
    await takeLeftToolbarScreenshot(page);
  });
});

test.describe('Reaction Tools', () => {
  test.beforeEach(async ({ page }) => {
    await waitForPageInit(page);
  });

  test('Icons for Reaction Mapping tools', async ({ page }) => {
    // A debounced editor update can close the dropdown after it opens, so
    // reopen the dropdown until the screenshot passes.
    await expect(async () => {
      await LeftToolbar(page).expandReactionMappingToolsDropdown();
      await takeMultitoolDropdownScreenshot(page);
    }).toPass({ timeout: 40_000 });
  });

  test('Icons for Arrow Tools', async ({ page }) => {
    await LeftToolbar(page).expandArrowToolsDropdown();
    await takeMultitoolDropdownScreenshot(page);
  });
});

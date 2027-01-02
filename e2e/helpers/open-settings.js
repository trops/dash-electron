/**
 * Opens Settings from the left nav, as a user does. Since dash-core DASH-374
 * (John, 2027-01-01) Settings is the first item of the account menu at the
 * foot of the nav; before it, the nav had a Settings button of its own.
 */
const button = (window, name) => window.getByRole("button", { name }).first();

/** Settings' button in the nav, with the account menu opened when it's there. */
async function settingsButton(window) {
    const account = button(window, /^Account: /);
    await account.waitFor({ timeout: 15000 });
    const settings = button(window, /^Settings/);
    if (!(await settings.isVisible().catch(() => false))) {
        await account.click();
        await settings.waitFor({ timeout: 5000 });
    }
    return settings;
}

async function openSettings(window) {
    await (await settingsButton(window)).click();
}

module.exports = { openSettings, settingsButton };

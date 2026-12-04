import { installedBadgeText } from "./installedBadgeText";

test("an update in place says Updated, not Remixed", () => {
    expect(installedBadgeText(true, "update", "@ai-built/fsprobe2")).toBe(
        "Updated @ai-built/fsprobe2"
    );
    expect(installedBadgeText(true, "remix", "@ai-built/fsprobe3")).toBe(
        "Remixed as @ai-built/fsprobe3"
    );
    expect(installedBadgeText(false, null, "@ai-built/new")).toBe(
        "Installed as @ai-built/new"
    );
});

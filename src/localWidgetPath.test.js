import { parseLocalWidgetPath } from "./localWidgetPath";

describe("parseLocalWidgetPath", () => {
    test("finds a widget in its package folder or the package's widgets/", () => {
        const found = { folder: "Weather", componentName: "WeatherWidget" };
        expect(parseLocalWidgetPath("./Weather/WeatherWidget.dash.js")).toEqual(
            found
        );
        expect(
            parseLocalWidgetPath("./Weather/widgets/WeatherWidget.dash.js")
        ).toEqual(found);
    });

    test("nothing else counts", () => {
        [
            "./WeatherWidget.dash.js",
            "./Weather/other/WeatherWidget.dash.js",
            "./Weather/widgets/more/WeatherWidget.dash.js",
            "./Weather/widgets/WeatherWidget.js",
        ].forEach((p) => expect(parseLocalWidgetPath(p)).toBeNull());
    });
});

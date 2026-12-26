/**
 * Template Widget
 *
 * I'm a Widget.
 * I can be placed directly into the layout.
 * - my props are very interesting! If you configure userConfig, the keys will be the prop names and you can access them.
 *
 * @package Template
 */
import { Widget } from "@trops/dash-core";
import { Heading2, SubHeading3, Panel } from "@trops/dash-react";

export const TemplateWidget = ({
    title = "Hello",
    subtitle = "Im a widget.",
    api,
    ...props
}) => {
    /*
    // Save something for this widget, and load it again (in an async function):
    await api.saveState({ count: 1 });
    const state = await api.loadState({ count: 0 });

    // Send and receive events: in a component you render inside <Widget>,
    // with useWidgetEvents from @trops/dash-core. List the names in the
    // .dash.js file (events and eventHandlers), then connect them to other
    // widgets on the dashboard.
    const { publishEvent, listen, listeners } = useWidgetEvents();
    publishEvent("itemSaved", { id: 1 });
    useEffect(() => {
        listen(listeners, {
            itemChosen: ({ message }) => console.log(message),
        });
    }, [listen, listeners]);
    */

    /*
    // Use a connection named in the .dash.js file's connections, with
    // useConnection from @trops/dash-core (in the same inner component):
    const slack = useConnection("slack-mcp-server");
    useEffect(() => {
        if (!slack.isConnected || slack.tools.length === 0) return;
        slack.callTool("channels_list", {}).then(console.log);
    }, [slack.isConnected, slack.tools.length]);
    */

    // These are dash-react components, so they follow the user's theme.
    return (
        <Widget {...props} width={"w-full"} height={"h-full"}>
            <Panel>
                <Heading2 title={title} />
                <SubHeading3 title={subtitle} />
            </Panel>
        </Widget>
    );
};

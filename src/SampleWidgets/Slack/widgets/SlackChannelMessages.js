/**
 * SlackChannelMessages
 *
 * Displays message history for a Slack channel.
 * Listens for channelSelected events to auto-refresh.
 * Publishes messageSelected when a message is clicked.
 *
 * @package Slack
 */
import { useState, useEffect, useRef, useContext } from "react";
import {
    AlertBanner,
    Button2,
    Caption2,
    Panel,
    SubHeading2,
    SubHeading3,
    ThemeContext,
    useStatusTokens,
} from "@trops/dash-react";
import { Widget, useConnection, useWidgetEvents } from "@trops/dash-core";
import { parseMcpResponse, peopleNames, toMessage } from "../utils/mcpUtils";

function SlackChannelMessagesContent({ title, widgetId }) {
    const { isConnected, isConnecting, error, tools, callTool, status } =
        useConnection("@oomol-lab/open-connector/slack");
    const { publishEvent, listen, listeners } = useWidgetEvents();
    const { currentTheme } = useContext(ThemeContext);
    const statusTokens = useStatusTokens();

    const [channelId, setChannelId] = useState(null);
    const [channelName, setChannelName] = useState(null);
    const [messages, setMessages] = useState([]);
    const [selectedTs, setSelectedTs] = useState(null);
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState(null);

    // useRef-stored handler so re-renders don't tear the listener
    // down and re-register it every cycle (rubric: "useWidgetEvents
    // → publishEvent + listen with useRef handlers"). The ref's
    // current always points at the latest setters so the closure
    // doesn't go stale.
    const channelSelectedRef = useRef(null);
    // DashboardPublisher wraps the published value in
    // { message, event, uuid } — unwrap before reading fields,
    // otherwise payload.id / payload.name come back undefined and
    // the widget silently never loads.
    channelSelectedRef.current = (envelope) => {
        const payload = envelope?.message || envelope;
        setChannelId(payload.id);
        setChannelName(payload.name);
    };

    useEffect(() => {
        listen(listeners, {
            channelSelected: (payload) => channelSelectedRef.current(payload),
        });
    }, [listen, listeners]);

    const fetchMessages = async (id) => {
        if (!id) return;
        setLoading(true);
        setResult(null);
        try {
            const res = await callTool("get_channel_messages_slack", {
                channelId: id,
            });
            const { data, error: mcpError } = parseMcpResponse(res, {
                arrayKeys: ["messages"],
            });
            if (mcpError) {
                setResult({ type: "error", text: mcpError });
                return;
            }
            const names = await peopleNames(callTool);
            const list = (Array.isArray(data) ? data : []).map((m) =>
                toMessage(m, names)
            );
            setMessages(list);
            setResult({
                type: list.length > 0 ? "success" : "error",
                text:
                    list.length > 0
                        ? `${list.length} message(s) loaded`
                        : "No messages found",
            });
        } catch (err) {
            setResult({ type: "error", text: err.message });
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (isConnected && channelId) {
            fetchMessages(channelId);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isConnected, channelId]);

    const handleSelectMessage = (msg) => {
        const ts = msg.ts || msg.timestamp;
        setSelectedTs(ts);
        publishEvent("messageSelected", {
            ts,
            channel: channelId,
            text: msg.text || "",
            user: msg.user || msg.username || "unknown",
        });
    };

    const formatTimestamp = (ts) => {
        if (!ts) return "";
        try {
            const date = new Date(parseFloat(ts) * 1000);
            return date.toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
            });
        } catch {
            return ts;
        }
    };

    const rowSurface = `${currentTheme?.["bg-primary-dark"] || ""} ${
        currentTheme?.["hover-bg-primary-dark"] || ""
    }`;
    const selectedSurface = `border ${
        currentTheme?.["bg-secondary-dark"] || ""
    } ${currentTheme?.["text-secondary-light"] || ""} ${
        currentTheme?.["border-secondary-medium"] || ""
    }`;
    const bodyText = currentTheme?.["text-primary-medium"] || "";
    const accentText = currentTheme?.["text-secondary-medium"] || "";

    return (
        <div className="flex flex-col gap-4 h-full text-sm overflow-y-auto">
            <SubHeading2 title={title} />

            {/* Connection Status */}
            <div className="flex items-center gap-2 text-xs">
                <span
                    className={`inline-block w-2 h-2 rounded-full ${
                        isConnected
                            ? statusTokens.success.solidBg
                            : isConnecting
                            ? `${statusTokens.warning.solidBg} animate-pulse`
                            : error
                            ? statusTokens.error.solidBg
                            : currentTheme?.["bg-primary-medium"] || ""
                    }`}
                />
                <Caption2 className="font-mono">{status}</Caption2>
                <Caption2 className="opacity-70 whitespace-nowrap">
                    ({tools.length} tools)
                </Caption2>
            </div>

            {error && (
                <AlertBanner variant="error" size="compact" message={error} />
            )}

            {/* Channel Info */}
            <div className="space-y-2">
                <div className="flex items-center justify-between">
                    <SubHeading3
                        title={
                            channelName
                                ? `#${channelName}`
                                : "No channel selected"
                        }
                    />
                    <Button2
                        size="sm"
                        onClick={() => fetchMessages(channelId)}
                        disabled={!isConnected || loading || !channelId}
                    >
                        {loading ? "Loading..." : "Refresh"}
                    </Button2>
                </div>
            </div>

            {/* Messages */}
            {messages.length > 0 && (
                <div className="flex-1 overflow-y-auto space-y-2">
                    {messages.map((msg, i) => (
                        <button
                            key={msg.ts || i}
                            onClick={() => handleSelectMessage(msg)}
                            className={`w-full text-left px-2 py-2 rounded text-xs transition-colors ${
                                selectedTs === (msg.ts || msg.timestamp)
                                    ? selectedSurface
                                    : `${rowSurface} ${bodyText}`
                            }`}
                        >
                            <div className="flex items-center gap-2 mb-1">
                                <span className={`font-semibold ${accentText}`}>
                                    {msg.user || msg.username || "unknown"}
                                </span>
                                <Caption2>
                                    {formatTimestamp(msg.ts || msg.timestamp)}
                                </Caption2>
                            </div>
                            <div className="whitespace-pre-wrap break-words">
                                {msg.text || ""}
                            </div>
                        </button>
                    ))}
                </div>
            )}

            {/* No-channel state — distinct from "channel picked but
                no messages" so the user sees a clear next step
                (pair this widget with SlackListChannels). */}
            {!loading && !channelId && (
                <Caption2 block className="italic">
                    {isConnected
                        ? "Pick a channel in SlackListChannels to load its messages."
                        : "Connect the Slack provider in Settings to load messages."}
                </Caption2>
            )}

            {/* Channel picked, but the history is empty. */}
            {!loading && channelId && messages.length === 0 && !error && (
                <Caption2 block className="italic">
                    #{channelName || "channel"} has no recent messages.
                </Caption2>
            )}

            {/* Last-fetch failure: subtle inline notice. The provider-
                level error already renders in the panel above. */}
            {result && result.type === "error" && (
                <div className={`text-xs ${statusTokens.error.icon}`}>
                    Last fetch failed: {result.text}
                </div>
            )}
        </div>
    );
}

export const SlackChannelMessages = ({
    title = "Channel Messages",
    widgetId,
    ...props
}) => {
    return (
        <Widget {...props} width="w-full" height="h-full">
            <Panel>
                <SlackChannelMessagesContent
                    title={title}
                    widgetId={widgetId}
                />
            </Panel>
        </Widget>
    );
};

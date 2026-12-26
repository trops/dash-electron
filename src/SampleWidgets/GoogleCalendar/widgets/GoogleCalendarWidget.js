/**
 * GoogleCalendarWidget
 *
 * View today's agenda, upcoming meetings with join links, and create events
 * via a Google Calendar connection (@cocal/google-calendar-mcp).
 *
 * @package Google Calendar
 */
import { useState, useCallback, useEffect, useRef, useContext } from "react";
import {
    Button2,
    Panel,
    SegmentedControl,
    SubHeading2,
    SubHeading3,
    AlertBanner,
    Caption2,
    ThemeContext,
    useStatusTokens,
} from "@trops/dash-react";
import { Widget, useConnection } from "@trops/dash-core";
import { EventList } from "./components/EventList";
import { CreateEventForm } from "./components/CreateEventForm";
import { McpDebugLog } from "../components/McpDebugLog";
import { McpReauthBanner } from "../components/McpReauthBanner";
import { extractMcpText, safeParse } from "../utils/mcpUtils";

function toLocalISO(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return (
        date.getFullYear() +
        "-" +
        pad(date.getMonth() + 1) +
        "-" +
        pad(date.getDate()) +
        "T" +
        pad(date.getHours()) +
        ":" +
        pad(date.getMinutes()) +
        ":" +
        pad(date.getSeconds())
    );
}

function startOfDay(date) {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return toLocalISO(d);
}

function endOfDay(date) {
    const d = new Date(date);
    d.setHours(23, 59, 59, 0);
    return toLocalISO(d);
}

function groupEventsByDay(events) {
    const groups = {};
    for (const event of events) {
        const dateStr =
            event.start?.dateTime?.slice(0, 10) ||
            event.start?.date ||
            "Unknown";
        if (!groups[dateStr]) groups[dateStr] = [];
        groups[dateStr].push(event);
    }
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
}

function formatDayHeader(dateStr) {
    const d = new Date(dateStr + "T00:00:00");
    const today = new Date();
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);

    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === tomorrow.toDateString()) return "Tomorrow";
    return d.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
    });
}

function GoogleCalendarContent({ title, defaultView }) {
    const {
        isConnected,
        isConnecting,
        error,
        tools,
        callTool,
        status,
        provider,
        connect,
        disconnect,
    } = useConnection("@cocal/google-calendar-mcp");
    const { currentTheme } = useContext(ThemeContext);
    const statusTokens = useStatusTokens();

    const [view, setView] = useState(defaultView || "today");
    const [events, setEvents] = useState([]);
    const [loading, setLoading] = useState(false);
    const [errorMsg, setErrorMsg] = useState(null);
    const [createLoading, setCreateLoading] = useState(false);
    const [debugLog, setDebugLog] = useState([]);
    const debugLogRef = useRef([]);

    const loadEvents = useCallback(
        async (viewType) => {
            setLoading(true);
            setErrorMsg(null);
            const now = new Date();
            let timeMin, timeMax;

            if (viewType === "today") {
                timeMin = startOfDay(now);
                timeMax = endOfDay(now);
            } else {
                timeMin = startOfDay(now);
                const weekEnd = new Date(now);
                weekEnd.setDate(weekEnd.getDate() + 7);
                timeMax = endOfDay(weekEnd);
            }

            const args = { calendarId: "primary", timeMin, timeMax };
            const entry = {
                id: Date.now(),
                timestamp: new Date(),
                toolName: "list-events",
                args,
                response: null,
                error: null,
                duration: 0,
            };
            const start = Date.now();
            try {
                const res = await callTool("list-events", args);
                entry.response = res;
                entry.duration = Date.now() - start;
                console.log(
                    "[GoogleCalendar] Raw response:",
                    JSON.stringify(res, null, 2)
                );

                // Check for MCP-level errors
                if (res?.isError) {
                    const errText = extractMcpText(res);
                    throw new Error(
                        errText || "list-events tool returned an error"
                    );
                }

                const text = extractMcpText(res);
                const parsed = safeParse(text);

                // If safeParse returned a string, JSON parsing failed — treat as error
                if (typeof parsed === "string") {
                    throw new Error(parsed || "Unexpected response format");
                }

                const list = Array.isArray(parsed)
                    ? parsed
                    : parsed?.events || parsed?.items || [];
                setEvents(list);
            } catch (err) {
                entry.error = err.message;
                entry.duration = Date.now() - start;
                setErrorMsg(err.message);
            } finally {
                const newLog = [entry, ...debugLogRef.current];
                debugLogRef.current = newLog;
                setDebugLog(newLog);
                setLoading(false);
            }
        },
        [callTool]
    );

    useEffect(() => {
        if (isConnected) {
            loadEvents(view);
        }
    }, [isConnected]); // eslint-disable-line react-hooks/exhaustive-deps

    const handleViewChange = (newView) => {
        setView(newView);
        if (newView !== "create" && isConnected) {
            loadEvents(newView);
        }
    };

    const handleCreateEvent = async (args) => {
        setCreateLoading(true);
        const entry = {
            id: Date.now(),
            timestamp: new Date(),
            toolName: "create-event",
            args,
            response: null,
            error: null,
            duration: 0,
        };
        const start = Date.now();
        try {
            const res = await callTool("create-event", args);
            entry.response = res;
            entry.duration = Date.now() - start;
            if (res?.isError) {
                throw new Error(extractMcpText(res) || "Couldn't create it");
            }
            setCreateLoading(false);
            return true;
        } catch (err) {
            entry.error = err.message;
            entry.duration = Date.now() - start;
            setErrorMsg(err.message);
            setCreateLoading(false);
            return false;
        } finally {
            setDebugLog((prev) => {
                const newLog = [entry, ...prev];
                debugLogRef.current = newLog;
                return newLog;
            });
        }
    };

    const viewButtons = [
        { key: "today", label: "Today" },
        { key: "week", label: "Week" },
        { key: "create", label: "Create" },
    ];

    const dayGroups = view === "week" ? groupEventsByDay(events) : null;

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

            {/* View Toggle */}
            <div className="flex items-center gap-1">
                <SegmentedControl
                    ariaLabel="Calendar view"
                    options={viewButtons.map((btn) => ({
                        value: btn.key,
                        label: btn.label,
                    }))}
                    value={view}
                    onChange={handleViewChange}
                />
                {view !== "create" && (
                    <Button2
                        size="sm"
                        onClick={() => loadEvents(view)}
                        disabled={!isConnected || loading}
                        className="ml-auto"
                    >
                        {loading ? "Loading..." : "Refresh"}
                    </Button2>
                )}
            </div>

            {/* Today View */}
            {view === "today" && (
                <EventList events={events} loading={loading} />
            )}

            {/* Week View */}
            {view === "week" && (
                <>
                    {loading ? (
                        <EventList events={[]} loading={true} />
                    ) : dayGroups && dayGroups.length > 0 ? (
                        <div className="space-y-3">
                            {dayGroups.map(([dateStr, dayEvents]) => (
                                <div key={dateStr}>
                                    <SubHeading3
                                        title={formatDayHeader(dateStr)}
                                    />
                                    <div className="mt-1">
                                        <EventList
                                            events={dayEvents}
                                            loading={false}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <Caption2 block className="italic">
                            No events found
                        </Caption2>
                    )}
                </>
            )}

            {/* Create View */}
            {view === "create" && (
                <CreateEventForm
                    onSubmit={handleCreateEvent}
                    loading={createLoading}
                />
            )}

            <McpReauthBanner
                error={errorMsg}
                provider={provider}
                catalogId="google-calendar"
                connect={connect}
                disconnect={disconnect}
                onReauthComplete={() => setErrorMsg(null)}
            />

            {errorMsg && (
                <AlertBanner
                    variant="error"
                    size="compact"
                    message={errorMsg}
                />
            )}

            <McpDebugLog entries={debugLog} />
        </div>
    );
}

export const GoogleCalendarWidget = ({
    title = "Calendar",
    defaultView = "today",
    ...props
}) => {
    return (
        <Widget {...props} width="w-full" height="h-full">
            <Panel>
                <GoogleCalendarContent
                    title={title}
                    defaultView={defaultView}
                />
            </Panel>
        </Widget>
    );
};

/**
 * GmailMessageView
 *
 * Displays full email content via the Gmail connection.
 * Listens for emailSelected events to load the selected email.
 *
 * @package Gmail
 */
import { useState, useEffect, useContext, useRef } from "react";
import {
    Panel,
    SubHeading2,
    SubHeading3,
    AlertBanner,
    Caption2,
    ThemeContext,
    useStatusTokens,
} from "@trops/dash-react";
import { Widget, useConnection, useWidgetEvents } from "@trops/dash-core";
import { McpDebugLog } from "../components/McpDebugLog";
import { McpReauthBanner } from "../components/McpReauthBanner";
import { extractMcpText, safeParse, parseEmailBody } from "../utils/mcpUtils";

function GmailMessageViewContent({ title }) {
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
    } = useConnection("@gongrzhe/server-gmail-autoauth-mcp");
    const { currentTheme } = useContext(ThemeContext);
    const statusTokens = useStatusTokens();

    const { listen, listeners } = useWidgetEvents();

    const [selectedEmail, setSelectedEmail] = useState(null);
    const [emailBody, setEmailBody] = useState(null);
    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(false);
    const [debugLog, setDebugLog] = useState([]);

    const handleReadEmail = async (emailData) => {
        setSelectedEmail(emailData);
        setEmailBody(null);
        setLoading(true);
        setResult(null);
        const id = emailData.id || emailData.messageId;
        const entry = {
            id: Date.now(),
            timestamp: new Date(),
            toolName: "read_email",
            args: { messageId: id },
            response: null,
            error: null,
            duration: 0,
        };
        const start = Date.now();
        try {
            const res = await callTool("read_email", {
                messageId: id,
            });
            entry.response = res;
            entry.duration = Date.now() - start;
            const text = extractMcpText(res);
            const parsed = safeParse(text);

            if (
                res?.isError ||
                (typeof parsed === "string" &&
                    parsed.toLowerCase().startsWith("error"))
            ) {
                setResult({
                    type: "error",
                    text: typeof parsed === "string" ? parsed : text,
                });
                return;
            }

            if (typeof parsed === "string") {
                setEmailBody(parseEmailBody(parsed));
            } else {
                setEmailBody(parsed);
            }
        } catch (err) {
            entry.error = err.message;
            entry.duration = Date.now() - start;
            setResult({ type: "error", text: err.message });
        } finally {
            setDebugLog((prev) => [entry, ...prev]);
            setLoading(false);
        }
    };

    // Kept in a ref so a new render doesn't register the listener again.
    const emailSelectedRef = useRef(null);
    emailSelectedRef.current = (envelope) => {
        // What was published arrives inside { message, event, uuid }.
        const payload = envelope?.message || envelope;
        if (payload?.id && isConnected) handleReadEmail(payload);
    };
    useEffect(() => {
        listen(listeners, {
            emailSelected: (envelope) => emailSelectedRef.current(envelope),
        });
    }, [listen, listeners]);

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

            {/* No Email Selected */}
            {!selectedEmail && !loading && (
                <Caption2 block className="text-center py-8">
                    No email selected. Click an email in the Inbox or Search
                    widget to view it here.
                </Caption2>
            )}

            {/* Loading */}
            {loading && (
                <Caption2 block className="text-center py-4 animate-pulse">
                    Loading email...
                </Caption2>
            )}

            {/* Email Body */}
            {emailBody && (
                <div className="space-y-2">
                    <SubHeading3
                        title={
                            emailBody.subject ||
                            selectedEmail?.subject ||
                            "Message"
                        }
                    />
                    <Caption2 block className="space-y-1">
                        <div>
                            From: {emailBody.from || selectedEmail?.from || "—"}
                        </div>
                        <div>To: {emailBody.to || "—"}</div>
                        <div>
                            Date: {emailBody.date || selectedEmail?.date || "—"}
                        </div>
                    </Caption2>
                    <div
                        className={`p-2 rounded text-xs overflow-auto max-h-64 whitespace-pre-wrap ${
                            currentTheme?.["bg-primary-dark"] || ""
                        } ${currentTheme?.["text-primary-medium"] || ""}`}
                    >
                        {emailBody.body ||
                            emailBody.text ||
                            JSON.stringify(emailBody, null, 2)}
                    </div>
                </div>
            )}

            <McpReauthBanner
                error={result?.type === "error" ? result.text : null}
                provider={provider}
                catalogId="gmail"
                connect={connect}
                disconnect={disconnect}
                onReauthComplete={() => setResult(null)}
            />

            {/* Error */}
            {result?.type === "error" && (
                <AlertBanner
                    variant="error"
                    size="compact"
                    message={result.text}
                />
            )}

            <McpDebugLog entries={debugLog} />
        </div>
    );
}

export const GmailMessageView = ({ title = "Email Viewer", ...props }) => {
    return (
        <Widget {...props} width="w-full" height="h-full">
            <Panel>
                <GmailMessageViewContent title={title} />
            </Panel>
        </Widget>
    );
};

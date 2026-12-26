/**
 * @jest-environment jsdom
 *
 * Our widgets against the connections they name.
 *
 *  - every widget's config and code name the same connection;
 *  - the widgets on OpenConnector are driven for real: each call is checked
 *    against the input schema of the OpenConnector version we ship, and each
 *    made-up answer against its output schema. A renamed action or field
 *    fails here instead of on someone's dashboard.
 */
import fs from "fs";
import path from "path";
import React from "react";
import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";

const Ajv = require("ajv/dist/2020");
const ajv = new Ajv({ strict: false, validateFormats: false });

const CATALOG = path.join(
    __dirname,
    "../../node_modules/@oomol-lab/open-connector/assets/open-connector/catalog/apps"
);
const action = (service, name) =>
    JSON.parse(
        fs.readFileSync(path.join(CATALOG, `${service}.json`), "utf8")
    ).actions.find((a) => a.name === name);

const mockState = { service: null, answers: {}, calls: [], handlers: {} };
const mockPublished = [];

// Same shape as Dash's own answer (dash-core electron/connectors).
const mockCallTool = async (tool, args) => {
    mockState.calls.push([tool, args]);
    const suffix = `_${mockState.service}`;
    if (!tool.endsWith(suffix)) throw new Error(`Unknown tool: ${tool}`);
    const found = action(mockState.service, tool.slice(0, -suffix.length));
    if (!found) throw new Error(`Unknown tool: ${tool}`);
    if (!ajv.validate(found.inputSchema, args))
        throw new Error(`${tool} input: ${ajv.errorsText()}`);
    const made = mockState.answers[tool];
    const answer = typeof made === "function" ? made(args) : made;
    if (answer?.isError)
        return {
            isError: true,
            content: [{ type: "text", text: answer.text }],
        };
    if (!ajv.validate(found.outputSchema, answer))
        throw new Error(`${tool} output: ${ajv.errorsText()}`);
    return { content: [{ type: "text", text: JSON.stringify(answer) }] };
};
const mockConnection = {
    isConnected: true,
    isConnecting: false,
    error: null,
    tools: [],
    status: "connected",
    callTool: (...args) => mockCallTool(...args),
};
const mockListeners = { any: true };
const mockListen = (_listeners, handlers) =>
    Object.assign(mockState.handlers, handlers);
const mockPublish = (name, payload) => mockPublished.push([name, payload]);

jest.mock("@trops/dash-core", () => {
    const React = require("react");
    return {
        Widget: ({ children }) => React.createElement("div", null, children),
        DashboardContext: React.createContext({}),
        AppContext: React.createContext({}),
        useConnection: () => mockConnection,
        useWidgetEvents: () => ({
            publishEvent: mockPublish,
            listen: mockListen,
            listeners: mockListeners,
        }),
    };
});

// Plain HTML in place of dash-react, whose build jest can't load.
jest.mock("@trops/dash-react", () => {
    const React = require("react");
    const h = React.createElement;
    const box = (props) =>
        h(
            "div",
            null,
            ["title", "label", "text", "message"].map((k) =>
                typeof props[k] === "string"
                    ? h("span", { key: k }, props[k])
                    : null
            ),
            props.children
        );
    const button = ({ title, children, onClick, disabled }) =>
        h("button", { type: "button", onClick, disabled }, title, children);
    // dash-react hands over the event only to a handler that reads .target.
    const input = ({ value, onChange, onKeyDown, placeholder }) =>
        h("input", {
            value,
            placeholder,
            onKeyDown,
            onChange: (e) =>
                /\.target\b/.test(onChange.toString())
                    ? onChange(e)
                    : onChange(e.target.value, e),
        });
    const parts = {
        ThemeContext: React.createContext({}),
        useStatusTokens: () =>
            Object.fromEntries(
                ["success", "warning", "error", "info"].map((k) => [k, {}])
            ),
        readableError: (e, fallback) =>
            e?.message || e?.content?.[0]?.text || fallback,
        InputText: input,
        TextArea: input,
        SelectInput: ({ value }) => h("div", null, value),
        Skeleton: Object.assign(() => null, {
            Text: () => null,
            Card: () => null,
        }),
    };
    return new Proxy(parts, {
        get: (all, name) =>
            all[name] ||
            (/^(Button|MenuItem)/.test(String(name)) ? button : box),
    });
});

const start = (service, answers) => {
    Object.assign(mockState, { service, answers, calls: [], handlers: {} });
    mockPublished.length = 0;
};
const called = (tool) =>
    mockState.calls.filter(([t]) => t === tool).map(([, args]) => args);
const send = (name, message) =>
    act(async () => mockState.handlers[name]({ message, event: name }));
const typeAndEnter = async (placeholder, value) => {
    const input = screen.getByPlaceholderText(placeholder);
    fireEvent.change(input, { target: { value } });
    await act(async () => {
        fireEvent.keyDown(input, { key: "Enter" });
    });
};

const widgetFiles = fs
    .readdirSync(__dirname, { recursive: true })
    .filter((f) => f.endsWith(".dash.js"))
    .map((f) => [path.basename(f, ".dash.js"), path.join(__dirname, f)]);

describe("every widget names its connection", () => {
    test.each(widgetFiles)("%s", (_name, file) => {
        const config = fs.readFileSync(file, "utf8");
        const code = fs.readFileSync(file.replace(".dash.js", ".js"), "utf8");
        const listed = [
            ...config.matchAll(/connections: \[\s*\{ id: "([^"]+)"/g),
        ].map((m) => m[1]);
        const used = [...code.matchAll(/useConnection\("([^"]+)"/g)].map(
            (m) => m[1]
        );
        expect(used).toEqual(listed);
        expect(config).not.toMatch(/providerClass: "mcp"/);
        expect(code).not.toMatch(/useMcpProvider\(/);
    });
});

describe("GitHub", () => {
    const user = { id: 1, login: "ann" };
    const issue = { id: 9, number: 7, title: "Broken", state: "open", user };
    const answers = {
        search_repositories_github: {
            total_count: 1,
            repositories: [
                { id: 1, name: "dash", full_name: "trops/dash", owner: user },
            ],
        },
        list_repository_issues_github: {
            issues: [
                issue,
                {
                    ...issue,
                    id: 10,
                    number: 8,
                    title: "A PR",
                    pull_request: {},
                },
            ],
        },
        get_issue_github: { ...issue, body: "It broke", comments: 2 },
        list_pull_requests_github: {
            pull_requests: [
                { id: 3, number: 8, title: "A PR", state: "open", user },
            ],
        },
    };
    beforeEach(() => start("github", answers));

    test("repositories, then their issues without the pull requests", async () => {
        const { GitHubWidget } = require("./GitHub/widgets/GitHubWidget");
        render(<GitHubWidget />);
        const input = screen.getAllByRole("textbox")[0];
        fireEvent.change(input, { target: { value: "dash" } });
        await act(async () => {
            fireEvent.keyDown(input, { key: "Enter" });
        });
        await act(async () => {
            fireEvent.click(await screen.findByText("trops/dash"));
        });
        expect(await screen.findByText(/Broken/)).toBeTruthy();
        expect(screen.queryByText(/A PR/)).toBeNull();
    });

    test("the repository list searches", async () => {
        const { GitHubRepoList } = require("./GitHub/widgets/GitHubRepoList");
        render(<GitHubRepoList />);
        const input = screen.getAllByRole("textbox")[0];
        fireEvent.change(input, { target: { value: "dash" } });
        await act(async () => {
            fireEvent.keyDown(input, { key: "Enter" });
        });
        expect(await screen.findByText("trops/dash")).toBeTruthy();
    });

    test("the issue list, detail and pull requests follow a pick", async () => {
        const { GitHubIssueList } = require("./GitHub/widgets/GitHubIssueList");
        const list = render(<GitHubIssueList />);
        await send("repoSelected", { fullName: "trops/dash" });
        expect(await screen.findByText(/Broken/)).toBeTruthy();
        expect(screen.queryByText(/A PR/)).toBeNull();
        list.unmount();

        const {
            GitHubIssueDetail,
        } = require("./GitHub/widgets/GitHubIssueDetail");
        const detail = render(<GitHubIssueDetail />);
        await send("issueSelected", { repo: "trops/dash", number: "7" });
        expect(await screen.findByText("It broke")).toBeTruthy();
        detail.unmount();

        const { GitHubPRList } = require("./GitHub/widgets/GitHubPRList");
        render(<GitHubPRList stateFilter="all" />);
        await send("repoSelected", { fullName: "trops/dash" });
        expect(await screen.findByText(/A PR/)).toBeTruthy();
        expect(called("list_pull_requests_github").at(-1).state).toBe("all");
    });
});

describe("Slack", () => {
    const channel = (id, name) => ({
        channelId: id,
        name,
        type: "public_channel",
        isArchived: false,
        isPrivate: false,
        isMember: true,
        topic: "",
        purpose: "",
    });
    const answers = {
        list_conversations_slack: ({ cursor }) =>
            cursor
                ? { conversations: [channel("C2", "random")], nextCursor: "" }
                : {
                      conversations: [channel("C1", "general")],
                      nextCursor: "n",
                  },
        get_channel_messages_slack: {
            messages: [{ ts: "1700000000.1", userId: "U1", text: "Hello" }],
            hasMore: false,
            nextCursor: "",
        },
        list_users_slack: {
            users: [
                {
                    userId: "U1",
                    username: "ann",
                    realName: "Ann Lee",
                    displayName: "Ann",
                    isBot: false,
                    isDeleted: false,
                    isAdmin: false,
                    isOwner: false,
                },
            ],
            nextCursor: null,
        },
        post_message_slack: { ts: "1700000001.1", channelId: "C1" },
        search_messages_slack: {
            query: "hello",
            matches: [
                {
                    ts: "1700000000.1",
                    channelId: "C1",
                    channelName: "general",
                    username: "ann",
                    text: "Hello",
                },
            ],
            total: 1,
            pagination: {},
            paging: {},
            nextCursor: null,
        },
    };
    beforeEach(() => start("slack", answers));

    test("lists every page of channels and publishes the pick", async () => {
        const {
            SlackListChannels,
        } = require("./Slack/widgets/SlackListChannels");
        render(<SlackListChannels />);
        expect(await screen.findByText(/random/)).toBeTruthy();
        fireEvent.click(screen.getByText(/general/));
        expect(mockPublished).toEqual([
            ["channelSelected", { id: "C1", name: "general" }],
        ]);
    });

    test("a key without private channels still lists the public ones", async () => {
        start("slack", {
            ...answers,
            list_conversations_slack: ({ types }) =>
                types.includes("private_channel")
                    ? { isError: true, text: "missing_scope" }
                    : {
                          conversations: [channel("C1", "general")],
                          nextCursor: "",
                      },
        });
        const {
            SlackListChannels,
        } = require("./Slack/widgets/SlackListChannels");
        render(<SlackListChannels />);
        expect(await screen.findByText(/general/)).toBeTruthy();
    });

    test("messages show people by name", async () => {
        const {
            SlackChannelMessages,
        } = require("./Slack/widgets/SlackChannelMessages");
        render(<SlackChannelMessages />);
        await send("channelSelected", { id: "C1", name: "general" });
        expect(await screen.findByText("Hello")).toBeTruthy();
        expect(screen.getByText("Ann")).toBeTruthy();
    });

    test("posts a message", async () => {
        const {
            SlackPostMessage,
        } = require("./Slack/widgets/SlackPostMessage");
        render(<SlackPostMessage />);
        await send("channelSelected", { id: "C1", name: "general" });
        fireEvent.change(screen.getByRole("textbox"), {
            target: { value: "Hi" },
        });
        await act(async () => {
            fireEvent.click(screen.getByRole("button", { name: /send/i }));
        });
        expect(called("post_message_slack")).toEqual([
            { channelId: "C1", text: "Hi" },
        ]);
        expect(await screen.findByText("Message sent.")).toBeTruthy();
    });

    test("searches messages", async () => {
        const {
            SlackSearchMessages,
        } = require("./Slack/widgets/SlackSearchMessages");
        render(<SlackSearchMessages />);
        await typeAndEnter("Search Slack messages...", "hello");
        expect(await screen.findByText("Hello")).toBeTruthy();
        expect(screen.getByText("#general")).toBeTruthy();
    });

    test("the all-in-one widget lists and sends", async () => {
        const { SlackWidget } = require("./Slack/widgets/SlackWidget");
        render(<SlackWidget />);
        await act(async () => {
            fireEvent.click(
                screen.getAllByRole("button", { name: /list|load/i })[0]
            );
        });
        fireEvent.click(await screen.findByText(/general/));
        const input = screen.getByRole("textbox");
        fireEvent.change(input, { target: { value: "Hi" } });
        await act(async () => {
            fireEvent.keyDown(input, { key: "Enter" });
        });
        expect(called("post_message_slack")).toEqual([
            { channelId: "C1", text: "Hi" },
        ]);
    });
});

describe("Notion", () => {
    const answers = {
        search_notion: {
            object: "list",
            results: [
                {
                    object: "page",
                    id: "p1",
                    url: "https://notion.so/p1",
                    last_edited_time: "2026-01-01T00:00:00.000Z",
                    properties: {
                        Task: {
                            type: "title",
                            title: [{ plain_text: "Plan" }],
                        },
                    },
                },
                {
                    object: "data_source",
                    id: "d1",
                    title: [{ plain_text: "Books" }],
                    properties: { Name: {}, Author: {} },
                },
            ],
            next_cursor: null,
            has_more: false,
        },
        retrieve_page_markdown_notion: {
            object: "page_markdown",
            id: "p1",
            markdown: "# The plan",
            truncated: false,
            unknown_block_ids: [],
            pageId: "p1",
            lastEditedTime: "2026-01-01T00:00:00.000Z",
        },
    };
    beforeEach(() => start("notion", answers));

    test("searches, and opens a page or a database", async () => {
        const { NotionWidget } = require("./Notion/widgets/NotionWidget");
        render(<NotionWidget />);
        await typeAndEnter("Search Notion...", "plan");
        await act(async () => {
            fireEvent.click(await screen.findByText("Plan"));
        });
        expect(await screen.findByText("# The plan")).toBeTruthy();
        fireEvent.click(screen.getByText("Back"));
        fireEvent.click(await screen.findByText("Books"));
        expect(await screen.findByText("Columns: Name, Author")).toBeTruthy();
    });

    test("page search publishes the pick", async () => {
        const {
            NotionPageSearch,
        } = require("./Notion/widgets/NotionPageSearch");
        render(<NotionPageSearch initialQuery="plan" debounceMs={1} />);
        fireEvent.click(await screen.findByText("Books"));
        expect(mockPublished[0][1]).toMatchObject({
            id: "d1",
            title: "Books",
            object: "database",
        });
    });
});

describe("Algolia Search", () => {
    const answers = {
        list_indices_algolia: {
            items: [{ name: "books" }],
            page: 0,
            nbPages: 1,
        },
        search_index_algolia: {
            hits: [{ objectID: "b1", title: "Dune" }],
            nbHits: 1,
            page: 0,
            nbPages: 1,
        },
    };
    const open = (props) => {
        const {
            AlgoliaSearchWidget,
        } = require("./Algolia/widgets/AlgoliaSearchWidget");
        render(<AlgoliaSearchWidget {...props} />);
    };

    test("searches the first index the key can list", async () => {
        start("algolia", answers);
        open();
        await waitFor(() => screen.getByPlaceholderText("Search books..."));
        await typeAndEnter("Search books...", "dune");
        expect(await screen.findByText("Dune")).toBeTruthy();
        expect(called("search_index_algolia")[0]).toEqual({
            indexName: "books",
            query: "dune",
            page: 0,
            hitsPerPage: 10,
        });
    });

    test("a search-only key searches the Default Index", async () => {
        start("algolia", {
            ...answers,
            list_indices_algolia: { isError: true, text: "Not enough rights" },
        });
        open({ defaultIndex: "books" });
        await typeAndEnter("Search books...", "dune");
        expect(await screen.findByText("Dune")).toBeTruthy();
        expect(screen.queryByText(/Not enough rights/)).toBeNull();
    });
});

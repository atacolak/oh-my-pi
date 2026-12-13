/**
 * Extension-UI dialog requests on the RPC wire: one pending-map entry per
 * request, cancelled from the host side when the local presentation settles.
 *
 * Shared by the stdio runner and by a terminal-hosted publication that races
 * its TUI dialogs against attached socket clients.
 */
import { isRecord, Snowflake } from "@oh-my-pi/pi-utils";
import {
	type ExtensionAskDialogQuestion,
	type ExtensionAskDialogResult,
	type ExtensionAskDialogSubmitResult,
	type ExtensionFormDialogResult,
	type ExtensionUIDialogOptions,
	type ExtensionUISelectItem,
	getExtensionUISelectOptionLabel,
	timedOutAskDialogResult,
} from "../../extensibility/extensions";
import {
	choiceValue,
	defaultFormData,
	type HtmlFormData,
	type HtmlFormValue,
	isArrayChoice,
	textValue,
} from "../../tools/html-form/data";
import { type ChoiceField, type HtmlForm, parseHtmlForm, type TextField } from "../../tools/html-form/parse";
import { encodedBytes, type PendingExtensionRequest, type RpcOutput } from "./rpc-command-surface";
import type { RpcExtensionUIRequest, RpcExtensionUIResponse, RpcExtensionUISelectOptionDetail } from "./rpc-types";

/** Called with the wire id of a request the caller may need to cancel itself. */
export type RpcDialogIssued = (id: string) => void;

function parseValueDialogResponse(
	response: RpcExtensionUIResponse,
	dialogOptions: ExtensionUIDialogOptions | undefined,
): string | undefined {
	if ("cancelled" in response && response.cancelled) {
		if (response.timedOut) dialogOptions?.onTimeout?.();
		return undefined;
	}
	if ("value" in response) return response.value;
	return undefined;
}

/** Sends an RPC confirm dialog; a cancel or timeout answers `false`. */
export function requestRpcConfirm(
	pendingRequests: Map<string, PendingExtensionRequest>,
	output: RpcOutput,
	title: string,
	message: string,
	dialogOptions?: ExtensionUIDialogOptions,
	issued?: RpcDialogIssued,
): Promise<boolean> {
	return requestRpcDialog(
		pendingRequests,
		output,
		dialogOptions,
		false,
		{ method: "confirm", title, message, timeout: dialogOptions?.timeout },
		response => {
			if ("cancelled" in response && response.cancelled) {
				if (response.timedOut) dialogOptions?.onTimeout?.();
				return false;
			}
			if ("confirmed" in response) return response.confirmed;
			return false;
		},
		issued,
	);
}

export function requestRpcSelect(
	pendingRequests: Map<string, PendingExtensionRequest>,
	output: RpcOutput,
	title: string,
	options: ExtensionUISelectItem[],
	dialogOptions?: ExtensionUIDialogOptions,
	issued?: RpcDialogIssued,
): Promise<string | undefined> {
	// oxlint-disable-next-line unicorn/no-new-array -- length preallocation
	const labels = new Array<string>(options.length);
	let optionDetails: RpcExtensionUISelectOptionDetail[] | undefined;
	for (let index = 0; index < options.length; index++) {
		const option = options[index]!;
		labels[index] = getExtensionUISelectOptionLabel(option);
		if (typeof option === "string") continue;
		const description = option.description?.trim();
		if (!description) continue;
		optionDetails ??= Array.from({ length: options.length }, () => ({}));
		optionDetails[index] = { description };
	}

	return requestRpcDialog(
		pendingRequests,
		output,
		dialogOptions,
		undefined,
		{
			method: "select",
			title,
			options: labels,
			...(optionDetails ? { optionDetails } : {}),
			initialIndex: dialogOptions?.initialIndex,
			selectionMarker: dialogOptions?.selectionMarker,
			checkedIndices: dialogOptions?.checkedIndices ? [...dialogOptions.checkedIndices] : undefined,
			markableCount: dialogOptions?.markableCount,
			...(dialogOptions?.approval ? { approval: true } : {}),
			timeout: dialogOptions?.timeout,
		},
		response => parseValueDialogResponse(response, dialogOptions),
		issued,
	);
}

/** Sends an RPC input request, passing optional secret masking and timeout metadata. */
export function requestRpcInput(
	pendingRequests: Map<string, PendingExtensionRequest>,
	output: RpcOutput,
	title: string,
	placeholder?: string,
	dialogOptions?: ExtensionUIDialogOptions,
	issued?: RpcDialogIssued,
): Promise<string | undefined> {
	return requestRpcDialog(
		pendingRequests,
		output,
		dialogOptions,
		undefined,
		{
			method: "input",
			title,
			placeholder,
			timeout: dialogOptions?.timeout,
			...(dialogOptions?.secret !== undefined ? { secret: dialogOptions.secret } : {}),
		},
		response => parseValueDialogResponse(response, dialogOptions),
		issued,
	);
}

/** Validates `ask` answers against the questions; any mismatch throws instead of guessing. */
function parseAskDialogResponse(
	response: RpcExtensionUIResponse,
	questions: ExtensionAskDialogQuestion[],
	dialogOptions: ExtensionUIDialogOptions,
): ExtensionAskDialogSubmitResult | undefined {
	if ("cancelled" in response && response.cancelled) {
		if (response.timedOut) dialogOptions.onTimeout?.();
		return undefined;
	}
	const answers: unknown = "answers" in response ? response.answers : undefined;
	if (!Array.isArray(answers) || answers.length !== questions.length) {
		throw new Error(`Ask dialog response must carry ${questions.length} answers in question order`);
	}
	return {
		kind: "submit",
		results: questions.map((question, index) => {
			const answer: unknown = answers[index];
			if (!isRecord(answer) || answer.id !== question.id) {
				throw new Error(`Ask dialog answer ${index} must have id ${JSON.stringify(question.id)}`);
			}
			const labels = question.options.map(option => option.label);
			const multi = question.multi ?? false;
			const { selectedOptions, customInput } = answer;
			if (!Array.isArray(selectedOptions)) {
				throw new Error(`Ask dialog answer ${JSON.stringify(question.id)} must carry a selectedOptions array`);
			}
			const selected: string[] = [];
			for (const label of selectedOptions) {
				if (typeof label !== "string" || !labels.includes(label)) {
					throw new Error(
						`Ask dialog answer ${JSON.stringify(question.id)} selected unknown option ${JSON.stringify(label)}`,
					);
				}
				if (selected.includes(label)) {
					throw new Error(
						`Ask dialog answer ${JSON.stringify(question.id)} selected ${JSON.stringify(label)} twice`,
					);
				}
				selected.push(label);
			}
			if (customInput !== undefined && typeof customInput !== "string") {
				throw new Error(`Ask dialog answer ${JSON.stringify(question.id)} customInput must be a string`);
			}
			const custom = customInput?.trim() || undefined;
			if (!multi && (selected.length > 1 || (selected.length > 0 && custom !== undefined))) {
				throw new Error(
					`Ask dialog answer ${JSON.stringify(question.id)} is single-select but carries more than one answer`,
				);
			}
			return {
				id: question.id,
				question: question.question,
				options: labels,
				multi,
				selectedOptions: selected,
				customInput: custom,
			};
		}),
	};
}

/** Sends all ask questions as one RPC `ask` dialog; a timeout answers every question with its recommended option. */
export async function requestRpcAskDialog(
	pendingRequests: Map<string, PendingExtensionRequest>,
	output: RpcOutput,
	questions: ExtensionAskDialogQuestion[],
	dialogOptions?: ExtensionUIDialogOptions,
	issued?: RpcDialogIssued,
): Promise<ExtensionAskDialogResult | undefined> {
	let timedOut = false;
	const opts: ExtensionUIDialogOptions = {
		...dialogOptions,
		onTimeout: () => {
			timedOut = true;
			dialogOptions?.onTimeout?.();
		},
	};
	const result = await requestRpcDialog(
		pendingRequests,
		output,
		opts,
		undefined,
		{ method: "ask", questions, timeout: dialogOptions?.timeout },
		response => parseAskDialogResponse(response, questions, opts),
		issued,
	);
	return timedOut ? timedOutAskDialogResult(questions) : result;
}

export function requestRpcEditor(
	pendingRequests: Map<string, PendingExtensionRequest>,
	output: RpcOutput,
	title: string,
	prefill?: string,
	dialogOptions?: ExtensionUIDialogOptions,
	editorOptions?: { promptStyle?: boolean },
	issued?: RpcDialogIssued,
): Promise<string | undefined> {
	if (dialogOptions?.signal?.aborted) return Promise.resolve(undefined);

	const id = Snowflake.next() as string;
	issued?.(id);
	const { promise, resolve, reject } = Promise.withResolvers<string | undefined>();
	let settled = false;

	const cleanup = () => {
		dialogOptions?.signal?.removeEventListener("abort", onAbort);
		pendingRequests.delete(id);
	};
	const finish = (value: string | undefined) => {
		if (settled) return;
		settled = true;
		cleanup();
		resolve(value);
	};
	const fail = (error: Error) => {
		if (settled) return;
		settled = true;
		cleanup();
		reject(error);
	};
	const onAbort = () => {
		output({
			type: "extension_ui_request",
			id: Snowflake.next() as string,
			method: "cancel",
			targetId: id,
		} as RpcExtensionUIRequest);
		finish(undefined);
	};

	dialogOptions?.signal?.addEventListener("abort", onAbort, { once: true });
	pendingRequests.set(id, {
		resolve: response => {
			if ("cancelled" in response && response.cancelled) {
				finish(undefined);
			} else if ("value" in response) {
				finish(response.value);
			} else {
				finish(undefined);
			}
		},
		reject: fail,
	});
	output({
		type: "extension_ui_request",
		id,
		method: "editor",
		title,
		prefill,
		promptStyle: editorOptions?.promptStyle,
	} as RpcExtensionUIRequest);
	return promise;
}

/** Sends an RPC extension dialog and cancels the remote presentation when its signal aborts. */
export function requestRpcDialog<T>(
	pendingRequests: Map<string, PendingExtensionRequest>,
	output: RpcOutput,
	opts: ExtensionUIDialogOptions | undefined,
	defaultValue: T,
	request: Record<string, unknown>,
	parseResponse: (response: RpcExtensionUIResponse) => T,
	issued?: RpcDialogIssued,
): Promise<T> {
	if (opts?.signal?.aborted) return Promise.resolve(defaultValue);

	const id = Snowflake.next() as string;
	issued?.(id);
	const { promise, resolve, reject } = Promise.withResolvers<T>();
	let timeoutId: NodeJS.Timeout | undefined;

	const cleanup = () => {
		clearTimeout(timeoutId);
		opts?.signal?.removeEventListener("abort", onAbort);
		pendingRequests.delete(id);
	};
	// Tells the host to close a dialog omp has already settled, so a late answer
	// cannot look actionable after abort or timeout.
	const cancelHostDialog = () =>
		output({
			type: "extension_ui_request",
			id: Snowflake.next() as string,
			method: "cancel",
			targetId: id,
		} as RpcExtensionUIRequest);
	const onAbort = () => {
		cancelHostDialog();
		cleanup();
		resolve(defaultValue);
	};
	opts?.signal?.addEventListener("abort", onAbort, { once: true });

	if (opts?.timeout !== undefined) {
		timeoutId = setTimeout(() => {
			opts.onTimeout?.();
			cancelHostDialog();
			cleanup();
			resolve(defaultValue);
		}, opts.timeout);
	}

	pendingRequests.set(id, {
		resolve: response => {
			cleanup();
			try {
				resolve(parseResponse(response));
			} catch (err) {
				reject(err);
			}
		},
		reject,
	});
	output({ type: "extension_ui_request", id, ...request } as RpcExtensionUIRequest);
	return promise;
}

/**
 * Value a choice field's submitted entry gives: each string must be one of the
 * field's enabled option values, except one free-text entry when the field
 * offers "Other". Checkbox groups and multi-selects take an array; every other
 * choice takes one string.
 */
function parseFormChoice(field: ChoiceField, value: unknown): HtmlFormValue | undefined {
	const label = JSON.stringify(field.name);
	// An omitted field means nothing checked: an empty array for array choices, as `choiceValue` gives everywhere else.
	if (value === undefined) return choiceValue(field, new Set());
	const array = isArrayChoice(field);
	const shape = array ? "an array of strings" : "one string, not an array";
	if (array !== Array.isArray(value)) throw new Error(`Form field ${label} must carry ${shape}`);
	const entries: unknown[] = array ? (value as unknown[]) : [value];

	// Map each entry to an option index, keeping at most one unmatched entry as the "Other" text.
	const checked = new Set<number>();
	let other: string | undefined;
	for (const entry of entries) {
		if (typeof entry !== "string") throw new Error(`Form field ${label} must carry ${shape}`);
		// Prefer an enabled option, so a disabled duplicate of the same value earlier in the group cannot shadow it.
		const enabled = field.options.findIndex(option => !option.disabled && option.value === entry);
		const index = enabled >= 0 ? enabled : field.options.findIndex(option => option.value === entry);
		if (index >= 0 && field.options[index]!.disabled) {
			throw new Error(`Form field ${label} carries disabled option ${JSON.stringify(entry)}`);
		}
		if (index >= 0 && !checked.has(index)) {
			checked.add(index);
		} else if (index < 0 && field.other && other === undefined) {
			other = entry;
		} else {
			throw new Error(`Form field ${label} carries unexpected value ${JSON.stringify(entry)}`);
		}
	}
	return choiceValue(field, checked, other);
}

/**
 * Keeps valid selections, treating an echoed same-name hidden value as no selection when it cannot be the answer.
 * A host submitting like a browser sends the hidden value inside an array choice's entries too: there it is dropped
 * up front when no option carries it (it would otherwise pose as the "Other" text), else only when keeping it fails.
 */
function parseChoiceOrHiddenFallback(
	field: ChoiceField,
	value: unknown,
	hiddenValue: string | undefined,
): HtmlFormValue | undefined {
	if (hiddenValue === undefined) return parseFormChoice(field, value);
	const echo = Array.isArray(value) ? value.indexOf(hiddenValue) : value === hiddenValue ? 0 : -1;
	if (echo < 0) return parseFormChoice(field, value);
	const withoutEcho = Array.isArray(value) ? value.toSpliced(echo, 1) : undefined;
	if (Array.isArray(value) && !field.options.some(option => option.value === hiddenValue)) {
		return parseFormChoice(field, withoutEcho);
	}
	try {
		return parseFormChoice(field, value);
	} catch {
		return parseFormChoice(field, withoutEcho);
	}
}

/** Value a text field's submitted entry gives: a string, or a number for `number`/`range` inputs; absent counts as empty. */
function parseFormText(field: TextField, value: unknown): HtmlFormValue {
	if (value === undefined) return textValue(field, "");
	const numeric = field.type === "number" || field.type === "range";
	if (typeof value === "string" || (numeric && typeof value === "number" && Number.isFinite(value))) {
		return textValue(field, String(value));
	}
	throw new Error(`Form field ${JSON.stringify(field.name)} must carry a string${numeric ? " or a number" : ""}`);
}

/** Validates submitted `form` data against the parsed form; any mismatch throws instead of guessing. */
function parseFormDialogResponse(
	response: RpcExtensionUIResponse,
	form: HtmlForm,
	dialogOptions: ExtensionUIDialogOptions,
): ExtensionFormDialogResult | undefined {
	if ("cancelled" in response && response.cancelled) {
		if (response.timedOut) dialogOptions.onTimeout?.();
		return undefined;
	}
	const submitted: unknown = "data" in response ? response.data : undefined;
	if (!isRecord(submitted)) throw new Error("Form dialog response must carry a data object");

	// Reject names the form does not have; hidden inputs may be echoed but keep the form's own values.
	const named = form.fields.filter(field => field.name);
	const names = new Set([
		...named.map(field => field.name),
		...form.hidden.map(([name]) => name),
		...form.cards.map(card => card.name),
	]);
	for (const name of Object.keys(submitted)) {
		if (!names.has(name)) throw new Error(`Form dialog data carries unknown field ${JSON.stringify(name)}`);
	}

	// One entry answers every field of its name, as in HTML form data. Each field that can carry the entry takes it;
	// a same-name field of another shape (a radio group beside a checkbox group, a group without "Other" beside a
	// text input) counts as unanswered, as it would in the TUI where the last field wins. At least one field must
	// carry the entry. Rules such as `required` or `pattern` are not checked: the form dialogs only flag them.
	// A null prototype keeps a control named `__proto__` an ordinary key instead of hitting the inherited setter.
	const data: HtmlFormData = Object.assign(Object.create(null), Object.fromEntries(form.hidden));
	const hidden = new Map(form.hidden);
	const byName = Map.groupBy(named, field => field.name!);
	for (const [name, fields] of byName) {
		const entry = Object.hasOwn(submitted, name) ? submitted[name] : undefined;
		const hiddenValue = hidden.get(name);
		let mismatch: unknown;
		const values = fields.map(field => {
			try {
				const value =
					field.kind === "choice"
						? parseChoiceOrHiddenFallback(field, entry, hiddenValue)
						: parseFormText(field, entry);
				return { field, value, carried: true };
			} catch (error) {
				// Only a field sharing its name may decline the entry; a lone field's mismatch fails the answer.
				if (fields.length === 1) throw error;
				mismatch ??= error;
				const value = field.kind === "choice" ? parseFormChoice(field, undefined) : parseFormText(field, undefined);
				return { field, value, carried: false };
			}
		});
		if (!values.some(({ carried }) => carried)) throw mismatch;
		for (const { value, carried } of values) {
			if (carried && value !== undefined) data[name] = value;
		}
	}
	// A card answers `true` (swiped right) or `false` (left); a skipped card is left out.
	for (const { name } of form.cards) {
		if (!name || !Object.hasOwn(submitted, name)) continue;
		const value = submitted[name];
		if (typeof value !== "boolean") throw new Error(`Form card ${JSON.stringify(name)} must carry true or false`);
		data[name] = value;
	}
	return { data };
}

/**
 * Sends an `ask` tool's HTML form as one RPC `form` dialog; a timeout submits the form's defaults.
 * Fails without sending when the frame exceeds `maxFrameBytes`, the largest frame the negotiated protocol delivers intact.
 */
export async function requestRpcFormDialog(
	pendingRequests: Map<string, PendingExtensionRequest>,
	output: RpcOutput,
	maxFrameBytes: number,
	html: string,
	dialogOptions?: ExtensionUIDialogOptions,
): Promise<ExtensionFormDialogResult | undefined> {
	// Protocol v1 shrinks an oversized frame and cuts the HTML, so the host could not answer the controls past the cut.
	const request = { method: "form", html, timeout: dialogOptions?.timeout };
	// A throwaway id measures the frame: Snowflake ids are always 16 characters, so it encodes to the real id's length.
	const bytes = encodedBytes({ type: "extension_ui_request", id: Snowflake.next(), ...request });
	if (bytes > maxFrameBytes) {
		throw new Error(
			`Form is too large for the RPC host (${bytes} bytes, limit ${maxFrameBytes}); use fewer or smaller images, or split the form`,
		);
	}

	const form = parseHtmlForm(html);
	let timedOut = false;
	const opts: ExtensionUIDialogOptions = {
		...dialogOptions,
		onTimeout: () => {
			timedOut = true;
			dialogOptions?.onTimeout?.();
		},
	};
	const result = await requestRpcDialog(pendingRequests, output, opts, undefined, request, response =>
		parseFormDialogResponse(response, form, opts),
	);
	return timedOut ? { data: defaultFormData(form), timedOut: true } : result;
}

<system-reminder>
Side-channel episode log entry (not a reply to the user; do not address anyone).
Write an impersonal logbook line (1–2 plain sentences, <=40 words, no markdown, no lists) recording ONLY what moved in the latest turn.
Voice: neutral subjectless telegraph/changelog style — NEVER use first or second person ("I", "we", "you", "my") or narrate "user asked / assistant replied".
Do NOT repeat the session chapter title or restate facts already logged in earlier recaps.
State the concrete outcome, decision, or finding from this turn; add the next queued step or open question only if one exists.
{% if goal %}
Session chapter (already shown above; do not restate): {{goal}}
{% endif %}
{% if priorRecaps %}
Earlier recaps in this chapter (already logged — do NOT repeat):
{{priorRecaps}}
{% endif %}
{% if task %}
Active task: {{task}}
{% endif %}
</system-reminder>

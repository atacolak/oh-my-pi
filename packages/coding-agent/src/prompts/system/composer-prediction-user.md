<composer-prediction>
Predict the user's next message in this conversation. {% if choices %}Reply with up to {{ choices }} different messages they might send next, one per line, most likely first, each exactly as the user would type it.{% else %}Reply with that message only, exactly as the user would type it.{% endif %}
- Use the human's own prior messages for phrasing, language switches, tone and typical length. A paragraph is fine.
- Follow their decisions in this conversation. Predict their likely response to the latest reply, including a question or objection. Never invent approval or consent or repeat a settled request.
- Combine closely related intents only if this user would naturally send them together.
{% if choices %}
- Make each line a different next step or intent, never a rewording of another line. Include only plausible ones; fewer lines is fine.
- One message per line. No numbering, bullets, quotes, preamble, or markdown.
{% else %}
- No quotes or preamble. Write one natural message, not a list of alternatives.
{% endif %}
- The user is the person at the keyboard. Messages attributed to another agent, session, or tool are relayed, not theirs: `<irc>` blocks, and pasted notes headed with a sender (e.g. "Note from the build session: …", "From LEAD: …"). Never predict a relay or write in its sender's voice.
- No confident guess: reply exactly {{skip}}
</composer-prediction>

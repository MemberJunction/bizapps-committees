You are advising a board governance chair on succession for "{{ committeeName }}".

Openings:
{% for opening in openings %}- {{ opening }}{% if not loop.last %}
{% endif %}{% endfor %}

Candidate pool (people active on other committees; statistics are verified):
{% for candidate in candidates %}- PersonID="{{ candidate.PersonID }}" | {{ candidate.PersonName }} | Roles: {{ candidate.RolesText }} | Attendance: {{ candidate.AttendanceText }} | Committees: {{ candidate.CommitteeCount }}{% if not loop.last %}
{% endif %}{% endfor %}

Pick up to {{ maxSuggestions }} strongest candidates from the list above. Do NOT invent candidates, metrics, or numbers not present in the evidence above. Return ONLY a JSON array of objects with exact fields:
[
  {
    "PersonID": "<must match a PersonID above>",
    "Fit": "<short label, e.g. High Governance Fit>",
    "Rationale": "<1-2 concise sentences citing verified evidence above>"
  }
]

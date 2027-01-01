"""
Applytic - demo seed data (rewritten for v3.3 / v3.4)

Fills ONE Applytic account with a realistic, internally consistent job search so
you can take screenshots (Board, Dashboard, Analytics, AI Coach, Interview Prep,
Resumes) without exposing real data. All company and people names are fictional.

What it writes for the account:
  - 30 applications with the current schema: salary + currency, follow-up dates,
    maxStage / firstResponseAt (v3.3), status history events that agree with them
  - timestamped notes, contacts, interview-prep question sets
  - pattern alerts (computed from the seeded data) for the Dashboard banner
  - a weekly goal (settings) so the progress bar and streak have something to show
  - optionally placeholder resume PDFs in S3 (--with-resumes)

Every item it creates carries  seedBatch = "applytic-demo-seed".  --clear removes
ONLY items carrying that tag, so it is safe to run against an account that also
has real applications.

Usage (from the repo root):

    pip install boto3
    # AWS credentials with read/write on the `applytic` table (and the resume
    # bucket if you use --with-resumes), e.g. the profile you use for `cdk deploy`

    python scripts/seed_data.py --user-id <COGNITO_SUB> --dry-run
    python scripts/seed_data.py --user-id <COGNITO_SUB>
    python scripts/seed_data.py --user-id <COGNITO_SUB> --with-resumes
    python scripts/seed_data.py --user-id <COGNITO_SUB> --clear

How to find the Cognito sub (it must be the `sub` claim, NOT the username - for
Google sign-in they differ). Signed in to the app, open DevTools > Console:

    const k = Object.keys(localStorage).find(k => k.endsWith('.idToken'));
    JSON.parse(atob(localStorage[k].split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).sub

or with the AWS CLI:

    aws cognito-idp list-users --user-pool-id us-east-1_lKeh8H3Tx \
        --filter 'email = "you@example.com"' \
        --query 'Users[0].Attributes[?Name==`sub`].Value' --output text
"""

import argparse
import random
import sys
import uuid
from datetime import datetime, timedelta, timezone

import boto3
from boto3.dynamodb.conditions import Key

TABLE_NAME = "applytic"
REGION = "us-east-1"
SEED_TAG = "applytic-demo-seed"
NS = uuid.UUID("6f1a2f0e-5a52-4e0b-9a0e-3c2f1d7b9a11")  # fixed: same user -> same ids

STAGE_ORDER = ["applied", "screened", "interview", "offer"]  # rejected/withdrawn are terminal states, not stages
VALID_STATUSES = set(STAGE_ORDER) | {"rejected", "withdrawn"}
RESUME_VERSIONS = ["v1-generic", "v2-fullstack", "v3-ml-focused"]
WEEKLY_GOAL = 3

# ── The demo job search ───────────────────────────────────────────────────────
# path = [(status, days after applying), ...]; the first entry is always
# ("applied", 0). Every offset must be <= daysAgo (checked by validate_specs).
# Story the data tells (the script prints the real numbers when it runs):
#   v3-ml-focused converts best, v1-generic never gets a response, referrals
#   always get past the first screen, cold applies and enterprise are dead ends.

A = "applied"; S = "screened"; I = "interview"; O = "offer"; R = "rejected"; W = "withdrawn"
LI = "linkedin"; REF = "referral"; COLD = "cold"; JB = "job-board"
V1, V2, V3 = RESUME_VERSIONS

APPLICATIONS = [
    dict(co="Willow Analytics", role="ML Engineer", src=LI, resume=V3, size="mid", daysAgo=1,
         path=[(A, 0)], exp=150000),
    dict(co="Kestrel Robotics", role="Machine Learning Engineer", src=LI, resume=V3, size="startup", daysAgo=2,
         path=[(A, 0)], exp=160000, quick="Dream-ish company. Tailored the resume summary."),
    dict(co="Lumen AI", role="Applied Scientist", src=LI, resume=V3, size="startup", daysAgo=3,
         path=[(A, 0), (S, 1), (I, 3)], exp=165000, prep=dict(ml=True, practiced=4, answers=2),
         notes=[(1, "Recruiter screen done. Heavy focus on LLM evaluation work."),
                (3, "Hiring manager call booked. Prepare an evaluation-pipeline story.")],
         contacts=[dict(name="Maya Brandt", role="Recruiter", email="maya.brandt@lumen-ai.example",
                        linkedinUrl="https://www.linkedin.com/in/example-maya-brandt")]),
    dict(co="Northwind Labs", role="Senior ML Engineer", src=REF, resume=V3, size="mid", daysAgo=5,
         path=[(A, 0), (S, 1), (I, 4)], exp=175000, prep=dict(ml=True, practiced=6, answers=3),
         quick="Referral from a former teammate.",
         notes=[(1, "Referral went in on Monday, recruiter replied the next day."),
                (4, "Onsite loop: system design + ML breadth + behavioural. Thursday.")],
         contacts=[dict(name="Jordan Lee", role="Referral", email="jordan.lee@northwind-labs.example", linkedinUrl=""),
                   dict(name="Sam Okafor", role="Recruiter", email="sam.okafor@northwind-labs.example",
                        linkedinUrl="https://www.linkedin.com/in/example-sam-okafor")]),
    dict(co="Granite Data", role="ML Platform Engineer", src=LI, resume=V3, size="mid", daysAgo=6,
         path=[(A, 0), (S, 3)], exp=158000),
    dict(co="Helio Cloud", role="Backend Engineer", src=JB, resume=V2, size="mid", daysAgo=8,
         path=[(A, 0)], exp=140000, followUpInDays=3),
    dict(co="Brightline", role="Senior Software Engineer", src=LI, resume=V2, size="startup", daysAgo=9,
         path=[(A, 0), (S, 4), (I, 8)], exp=155000, prep=dict(ml=False, practiced=2, answers=1),
         notes=[(8, "Take-home submitted. Waiting on feedback, they said 3-5 days.")],
         contacts=[dict(name="Alex Moreau", role="Hiring Manager", email="", linkedinUrl="")]),
    dict(co="Orbital Pay", role="Staff Engineer", src=REF, resume=V2, size="mid", daysAgo=10,
         path=[(A, 0), (S, 2), (I, 6), (O, 9)], exp=185000, off=192000,
         salaryNotes="192k base + equity, sign-on negotiable",
         notes=[(9, "Verbal offer. Negotiating base and equity, decision due in a week.")],
         contacts=[dict(name="Riley Chen", role="Recruiter", email="riley.chen@orbital-pay.example", linkedinUrl="")]),
    dict(co="Quillbase", role="Software Engineer", src=COLD, resume=V2, size="startup", daysAgo=12,
         path=[(A, 0)], exp=135000),
    dict(co="Tessera", role="ML Engineer", src=LI, resume=V3, size="startup", daysAgo=13,
         path=[(A, 0), (S, 3), (I, 9), (R, 12)], exp=150000,
         notes=[(12, "Rejected after the final round. Feedback: wanted more production ML ownership.")]),
    dict(co="Meridian Group", role="Senior Software Engineer", src=LI, resume=V1, size="enterprise", daysAgo=15,
         path=[(A, 0), (R, 9)], exp=145000),
    dict(co="Cobalt Systems", role="Senior ML Engineer", src=REF, resume=V3, size="mid", daysAgo=16,
         path=[(A, 0), (S, 2), (I, 7), (O, 14)], exp=170000, off=182000,
         salaryNotes="182k base, 10% bonus", prep=dict(ml=True, practiced=10, answers=5),
         notes=[(7, "Strong loop. Team works on recommendation ranking."),
                (14, "Offer letter received. Reviewing the equity terms.")],
         contacts=[dict(name="Dana Whitfield", role="Hiring Manager", email="dana.whitfield@cobalt-systems.example",
                        linkedinUrl="https://www.linkedin.com/in/example-dana-whitfield")]),
    dict(co="Atlas Retail Tech", role="SDE II", src=JB, resume=V1, size="enterprise", daysAgo=18,
         path=[(A, 0), (R, 12)], exp=130000),
    dict(co="Fernhill", role="Full Stack Engineer", src=COLD, resume=V2, size="startup", daysAgo=19,
         path=[(A, 0), (R, 10)], exp=125000),
    dict(co="Nimbus Works", role="Backend Engineer", src=LI, resume=V2, size="mid", daysAgo=20,
         path=[(A, 0), (S, 5)], exp=142000),
    dict(co="Crestline Insurance", role="Senior Engineer", src=JB, resume=V1, size="enterprise", daysAgo=22,
         path=[(A, 0)], exp=138000, followUpInDays=-2, quick="No reply yet - follow up."),
    dict(co="Vantage Grid", role="Platform Engineer", src=COLD, resume=V1, size="mid", daysAgo=23,
         path=[(A, 0), (R, 14)], exp=140000),
    dict(co="Juniper Health", role="ML Engineer", src=LI, resume=V3, size="mid", daysAgo=25,
         path=[(A, 0), (S, 4), (I, 11), (R, 17)], exp=152000,
         notes=[(17, "Went with an internal candidate. Asked to stay in touch.")]),
    dict(co="Summit Telecom", role="Software Engineer II", src=LI, resume=V1, size="enterprise", daysAgo=26,
         path=[(A, 0), (R, 16)], exp=128000),
    dict(co="Oakridge Software", role="Senior Engineer", src=COLD, resume=V2, size="startup", daysAgo=28,
         path=[(A, 0)], exp=148000, followUpInDays=-5),
    dict(co="Stratus Logic", role="Backend Engineer", src=JB, resume=V2, size="mid", daysAgo=29,
         path=[(A, 0), (S, 6), (R, 11)], exp=138000),
    dict(co="Ardent Bank", role="Senior Software Engineer", src=LI, resume=V1, size="enterprise", daysAgo=31,
         path=[(A, 0), (R, 20)], exp=150000),
    dict(co="Zephyr Mobility", role="ML Engineer", src=LI, resume=V3, size="startup", daysAgo=33,
         path=[(A, 0), (S, 6)], exp=148000),
    dict(co="Harbor Logistics", role="Software Engineer", src=COLD, resume=V1, size="mid", daysAgo=35,
         path=[(A, 0), (R, 21)], exp=120000),
    dict(co="Paperplane", role="Senior Engineer", src=REF, resume=V2, size="startup", daysAgo=37,
         path=[(A, 0), (S, 3), (I, 10), (R, 20)], exp=150000,
         notes=[(20, "Rejected after onsite. Culture fit was the stated reason.")]),
    dict(co="Bastion Security", role="Backend Engineer", src=COLD, resume=V2, size="mid", daysAgo=40,
         path=[(A, 0), (W, 8)], exp=135000, quick="Withdrew - role moved to a different location."),
    dict(co="Pinewood Commerce", role="Senior Software Engineer", src=JB, resume=V1, size="enterprise", daysAgo=43,
         path=[(A, 0), (R, 25)], exp=142000),
    dict(co="Sable Analytics", role="Data Engineer", src=LI, resume=V3, size="mid", daysAgo=47,
         path=[(A, 0), (R, 18)], exp=135000),
    dict(co="Evergreen Systems", role="SDE II", src=JB, resume=V1, size="enterprise", daysAgo=50,
         path=[(A, 0), (R, 30)], exp=125000),
    dict(co="Lattice Works", role="Software Engineer", src=LI, resume=V1, size="mid", daysAgo=54,
         path=[(A, 0), (R, 35)], exp=130000),
]

# (question, talking-point answer). An answer is only ever stored next to the question it belongs to.
ML_QUESTIONS = [
    ("Walk me through how you would evaluate a model before shipping it to production.",
     "Offline metrics on a held-out set, slice analysis for weak segments, then a shadow run and a small canary before full rollout."),
    ("How do you detect and handle data drift after deployment?",
     "Compare live input and prediction distributions to the training baseline, alert on thresholds, retrain or roll back on a schedule."),
    ("Explain the bias-variance trade-off with an example from your own work.",
     "A deeper ranking model cut bias but overfit; regularisation plus more labelled data brought validation back in line."),
    ("Design a system that serves model predictions at low latency and high throughput.",
     "Feature cache, batched inference behind autoscaling, a p99 latency budget, and a cheaper fallback model on timeout."),
]
GENERAL_QUESTIONS = [
    ("Tell me about a time you debugged a production issue under pressure.",
     "Lead with the incident, then the root cause, then what we changed so it cannot recur."),
    ("Describe a technical decision you disagreed with and how you handled it.",
     "State the concern with data, propose a small experiment, then commit to the outcome either way."),
    ("How do you approach designing a system that needs to scale 10x?",
     "Start from requirements and failure modes, then partitioning and caching, then cost."),
    ("Tell me about a project you owned end to end. What would you change?",
     "Own the problem statement first; show the metric that moved and by how much."),
    ("How do you prioritise when several things are urgent?",
     "Rank by user impact and reversibility, say no early, and make the trade-off visible to stakeholders."),
    ("Why are you interested in joining {company}?",
     "Tie the team's problem to work I have shipped, then name one thing I want to learn there."),
    ("What do you know about {company}'s product and customers?",
     "Who pays, what job it does for them, and where I think the next constraint will be."),
    ("Where do you want to grow over the next few years?",
     "Deeper ownership of production ML systems, then mentoring and technical direction."),
    ("Tell me about a time you had to learn something quickly.",
     "Time-box the learning, build a thin vertical slice first, then ask for review early."),
    ("Describe a time you gave or received difficult feedback.",
     "Be specific and kind, focus on the behaviour and its impact, and agree a concrete next step."),
]


# ── pure helpers (no AWS) ─────────────────────────────────────────────────────

def rank(status):
    return STAGE_ORDER.index(status) if status in STAGE_ORDER else -1


def compute_max_stage(path_statuses):
    """Highest staged status ever reached (applied < screened < interview < offer)."""
    staged = [s for s in path_statuses if s in STAGE_ORDER]
    return max(staged, key=rank) if staged else "applied"


def validate_specs(specs=APPLICATIONS):
    for i, s in enumerate(specs):
        p = s["path"]
        assert p[0] == (A, 0), f"#{i} {s['co']}: path must start with ('applied', 0)"
        assert all(st in VALID_STATUSES for st, _ in p), f"#{i} {s['co']}: bad status"
        offs = [o for _, o in p]
        assert offs == sorted(offs), f"#{i} {s['co']}: offsets must not go backwards"
        assert offs[-1] <= s["daysAgo"], f"#{i} {s['co']}: event after today"
        assert s["resume"] in RESUME_VERSIONS
        assert s["src"] in {LI, REF, COLD, JB}
        assert s["size"] in {"startup", "mid", "enterprise"}
        terminal = [st for st, _ in p if st in (R, W)]
        assert len(terminal) <= 1 and (not terminal or p[-1][0] == terminal[0]), f"#{i}: terminal must be last"
        if "off" in s:
            assert p[-1][0] == O, f"#{i}: offeredSalary only on offers"
    # Weekly streak: any 7 consecutive days must hold >= WEEKLY_GOAL (3) applications, which
    # holds when no gap is over 2 days. Checked for the last 38 days = the four most recent
    # completed ISO weeks (a week can reach back at most 34 days), so the Dashboard streak
    # is at least 4. Older history is deliberately sparser - the search ramped up.
    recent = sorted(s["daysAgo"] for s in specs if s["daysAgo"] <= 38)
    assert recent[0] <= 2, "need an application in the last 2 days"
    assert all(b - a <= 2 for a, b in zip(recent, recent[1:])), "gaps over 2 days in the last 38 days would break the streak"


def iso(dt):
    return dt.isoformat()


def slug(name):
    return "".join(c.lower() if c.isalnum() else "-" for c in name).strip("-")


def make_questions(app_id, spec):
    prep = spec["prep"]
    pool = (ML_QUESTIONS if prep["ml"] else []) + GENERAL_QUESTIONS
    qs = []
    for n, (text, answer) in enumerate(pool[:10]):
        qs.append({
            "id": str(uuid.uuid5(NS, f"{app_id}:q:{n}")),
            "text": text.format(company=spec["co"]),
            "practiced": n < prep["practiced"],
            "answer": answer if n < prep["answers"] else "",
        })
    return qs


def build_dataset(user_id, now):
    """Returns (items, apps) - items is every DynamoDB item to write; apps the application items."""
    validate_specs()
    rng = random.Random(7)
    items, apps = [], []

    for i, spec in enumerate(APPLICATIONS):
        app_id = str(uuid.uuid5(NS, f"{user_id}:app:{i}"))
        applied_at = now - timedelta(days=spec["daysAgo"], hours=rng.randint(1, 6))

        # status history, strictly increasing, never in the future
        events, prev_status, prev_at = [], None, None
        for n, (status, offset) in enumerate(spec["path"]):
            at = applied_at + timedelta(days=offset, hours=0 if n == 0 else rng.randint(0, 5))
            at = min(at, now - timedelta(minutes=30))
            if prev_at is not None and at <= prev_at:
                at = prev_at + timedelta(minutes=1)
            events.append((prev_status, status, at))
            prev_status, prev_at = status, at

        statuses = [s for s, _ in spec["path"]]
        final_status, last_at = statuses[-1], events[-1][2]
        first_response = next((at for _, st, at in events if rank(st) >= 1), None)

        follow_up = None
        if "followUpInDays" in spec:
            follow_up = (now + timedelta(days=spec["followUpInDays"])).strftime("%Y-%m-%d")

        app = {
            "PK": f"USER#{user_id}", "SK": f"APP#{app_id}",
            "GSI1PK": f"USER#{user_id}", "GSI1SK": f"DATE#{iso(applied_at)}",
            "appId": app_id, "userId": user_id,
            "company": spec["co"], "role": spec["role"], "status": final_status,
            "dateApplied": applied_at.strftime("%Y-%m-%d"),
            "resumeVersion": spec["resume"], "source": spec["src"], "companySize": spec["size"],
            "jobDescUrl": f"https://example.com/careers/{slug(spec['co'])}/{slug(spec['role'])}",
            "notes": spec.get("quick", ""),
            "followUpDate": follow_up,
            "expectedSalary": spec.get("exp"), "offeredSalary": spec.get("off"),
            "salaryCurrency": "USD", "salaryNotes": spec.get("salaryNotes", ""),
            "maxStage": compute_max_stage(statuses),                      # v3.3
            "firstResponseAt": iso(first_response) if first_response else None,  # v3.3
            "createdAt": iso(applied_at), "updatedAt": iso(last_at),
            "entityType": "APPLICATION", "seedBatch": SEED_TAG,
        }
        items.append(app)
        apps.append(app)

        for n, (frm, to, at) in enumerate(events):
            items.append({
                "PK": f"APP#{app_id}", "SK": f"EVENT#{iso(at)}#{uuid.uuid5(NS, f'{app_id}:ev:{n}')}",
                "userId": user_id, "fromStatus": frm, "toStatus": to, "notes": "",
                "createdAt": iso(at), "entityType": "STATUS_EVENT", "seedBatch": SEED_TAG,
            })

        for n, (offset, text) in enumerate(spec.get("notes", [])):
            at = min(applied_at + timedelta(days=offset, hours=2), now - timedelta(minutes=10))
            note_id = str(uuid.uuid5(NS, f"{app_id}:note:{n}"))
            items.append({
                "PK": f"APP#{app_id}", "SK": f"NOTE#{iso(at)}#{note_id}", "noteId": note_id,
                "appId": app_id, "userId": user_id, "content": text, "createdAt": iso(at),
                "entityType": "NOTE", "seedBatch": SEED_TAG,
            })

        for n, c in enumerate(spec.get("contacts", [])):
            at = applied_at + timedelta(hours=1, minutes=n)
            cid = str(uuid.uuid5(NS, f"{app_id}:contact:{n}"))
            items.append({
                "PK": f"APP#{app_id}", "SK": f"CONTACT#{iso(at)}#{cid}", "contactId": cid,
                "appId": app_id, "userId": user_id, "name": c["name"], "email": c["email"],
                "linkedinUrl": c["linkedinUrl"], "role": c["role"], "createdAt": iso(at),
                "entityType": "CONTACT", "seedBatch": SEED_TAG,
            })

        if "prep" in spec:
            gen_at = next((at for _, st, at in events if st == I), last_at) + timedelta(hours=1)
            gen_at = min(gen_at, now - timedelta(minutes=5))
            items.append({
                "PK": f"APP#{app_id}", "SK": "PREP#v1", "appId": app_id, "userId": user_id,
                "questions": make_questions(app_id, spec),
                "generatedAt": iso(gen_at), "updatedAt": iso(gen_at),
                "entityType": "INTERVIEW_PREP", "seedBatch": SEED_TAG,
            })

    # alerts - the same three rules and wording the weekly digest uses (digest/handler.py)
    for message in build_alert_messages(apps):
        alert_id = str(uuid.uuid5(NS, f"{user_id}:alert:{message}"))
        at = now - timedelta(hours=18)
        items.append({
            "PK": f"USER#{user_id}", "SK": f"ALERT#{iso(at)}#{alert_id}", "alertId": alert_id,
            "userId": user_id, "message": message, "dismissed": False, "createdAt": iso(at),
            "ttl": int((now + timedelta(days=30)).timestamp()),
            "entityType": "ALERT", "seedBatch": SEED_TAG,
        })

    settings = {
        "PK": f"USER#{user_id}", "SK": "SETTINGS", "userId": user_id, "weeklyGoal": WEEKLY_GOAL,
        "streakCount": 0, "streakLastUpdated": now.strftime("%Y-%m-%d"),  # recomputed on first GET
        "createdAt": iso(now), "updatedAt": iso(now), "entityType": "USER_SETTINGS", "seedBatch": SEED_TAG,
    }
    return items, apps, settings


def responded(app):
    """v3.3 definition: ever reached screened or beyond."""
    return rank(app["maxStage"]) >= 1


def rate(group):
    return round(sum(responded(a) for a in group) / len(group) * 100, 1) if group else 0.0


def build_alert_messages(apps, min_apps=5):
    messages = []
    for field, label, phrase in (("resumeVersion", "resume", "resume"), ("source", "source", "applications")):
        groups = {}
        for a in apps:
            groups.setdefault(a[field], []).append(a)
        for key, group in groups.items():
            if len(group) >= min_apps and rate(group) == 0.0:
                if field == "resumeVersion":
                    messages.append(f"Your '{key}' resume has a 0% response rate across {len(group)} applications. "
                                    f"Consider revising it or switching versions.")
                else:
                    messages.append(f"Your '{key}' applications have a 0% response rate across {len(group)} applications. "
                                    f"This channel may not be working for you.")
    return messages


def iso_week_start(d):
    return (d - timedelta(days=d.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)


def summarize(apps, now):
    lines = []
    by_status = {}
    for a in apps:
        by_status[a["status"]] = by_status.get(a["status"], 0) + 1
    lines.append("Status: " + ", ".join(f"{k} {v}" for k, v in sorted(by_status.items())))
    lines.append(f"Response rate (reached screened or beyond): {rate(apps)}%   "
                 f"direct rejections: {sum(a['status'] == R and a['maxStage'] == A for a in apps)}")
    for field, title in (("resumeVersion", "By resume"), ("source", "By source"), ("companySize", "By company size")):
        groups = {}
        for a in apps:
            groups.setdefault(a[field], []).append(a)
        lines.append(f"{title}: " + ", ".join(f"{k} {rate(g)}% of {len(g)}" for k, g in sorted(groups.items())))
    cur = iso_week_start(now)
    weeks = []
    for w in range(0, 9):
        start = cur - timedelta(weeks=w)
        end = start + timedelta(weeks=1)
        weeks.append(sum(1 for a in apps if start <= datetime.strptime(a["dateApplied"], "%Y-%m-%d").replace(tzinfo=timezone.utc) < end))
    streak = 0
    for n in weeks[1:]:
        if n >= WEEKLY_GOAL:
            streak += 1
        else:
            break
    lines.append(f"Applications per week (this week first): {weeks}   goal {WEEKLY_GOAL}/week -> streak {streak}")
    return lines


# ── resume PDFs ───────────────────────────────────────────────────────────────

def make_pdf(text):
    content = f"BT /F1 22 Tf 72 700 Td ({text}) Tj ET"
    objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        "/Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(content)} >>\nstream\n{content}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for n, body in enumerate(objs, 1):
        offsets.append(len(out))
        out += f"{n} 0 obj\n{body}\nendobj\n".encode()
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return out


def resume_key(user_id, version):
    return f"resumes/{user_id}/{version}/resume-{version}.pdf"


# ── AWS I/O ───────────────────────────────────────────────────────────────────

def paginate_query(table, **kwargs):
    while True:
        result = table.query(**kwargs)
        yield from result.get("Items", [])
        if "LastEvaluatedKey" not in result:
            return
        kwargs["ExclusiveStartKey"] = result["LastEvaluatedKey"]


def seeded_app_ids(table, user_id):
    ids = []
    for item in paginate_query(table, IndexName="GSI1",
                               KeyConditionExpression=Key("GSI1PK").eq(f"USER#{user_id}")):
        if item.get("entityType") == "APPLICATION" and item.get("seedBatch") == SEED_TAG:
            ids.append(item["appId"])
    return ids


def delete_keys(table, keys):
    n = 0
    with table.batch_writer() as batch:
        for k in keys:
            batch.delete_item(Key=k)
            n += 1
    return n


def seed(table, user_id, now, s3=None, bucket=None):
    items, apps, settings = build_dataset(user_id, now)

    existing = seeded_app_ids(table, user_id)
    if existing:
        sys.exit(f"This account already has {len(existing)} seeded applications. "
                 f"Run with --clear first (it only removes seeded data).")

    with table.batch_writer() as batch:
        for item in items:
            batch.put_item(Item=item)

    if "Item" not in table.get_item(Key={"PK": f"USER#{user_id}", "SK": "SETTINGS"}):
        table.put_item(Item=settings)
        settings_msg = f"settings (weekly goal {WEEKLY_GOAL})"
    else:
        settings_msg = "settings left as they were (account already has some)"

    uploaded = 0
    if s3 and bucket:
        for v in RESUME_VERSIONS:
            s3.put_object(Bucket=bucket, Key=resume_key(user_id, v),
                          Body=make_pdf(f"Demo resume - {v}"), ContentType="application/pdf",
                          Metadata={"seed": SEED_TAG})
            uploaded += 1
    return items, apps, settings_msg, uploaded


def clear(table, user_id, s3=None, bucket=None):
    removed = {"applications": 0, "children": 0, "alerts": 0, "settings": 0, "resumes": 0}
    for app_id in seeded_app_ids(table, user_id):
        keys = [{"PK": i["PK"], "SK": i["SK"]} for i in paginate_query(
            table, KeyConditionExpression=Key("PK").eq(f"APP#{app_id}"))]
        removed["children"] += delete_keys(table, keys)
        table.delete_item(Key={"PK": f"USER#{user_id}", "SK": f"APP#{app_id}"})
        removed["applications"] += 1

    alert_keys = [{"PK": i["PK"], "SK": i["SK"]} for i in paginate_query(
        table, KeyConditionExpression=Key("PK").eq(f"USER#{user_id}") & Key("SK").begins_with("ALERT#"))
        if i.get("seedBatch") == SEED_TAG]
    removed["alerts"] = delete_keys(table, alert_keys)

    s = table.get_item(Key={"PK": f"USER#{user_id}", "SK": "SETTINGS"}).get("Item")
    if s and s.get("seedBatch") == SEED_TAG:
        table.delete_item(Key={"PK": s["PK"], "SK": s["SK"]})
        removed["settings"] = 1

    if s3 and bucket:
        for v in RESUME_VERSIONS:
            key = resume_key(user_id, v)
            try:
                head = s3.head_object(Bucket=bucket, Key=key)
            except Exception:
                continue
            if head.get("Metadata", {}).get("seed") == SEED_TAG:
                # versioned bucket: also remove old versions so nothing lingers
                for ver in s3.list_object_versions(Bucket=bucket, Prefix=key).get("Versions", []):
                    s3.delete_object(Bucket=bucket, Key=key, VersionId=ver["VersionId"])
                s3.delete_object(Bucket=bucket, Key=key)
                removed["resumes"] += 1
    return removed


def main():
    p = argparse.ArgumentParser(description="Seed (or clear) Applytic demo data for one account")
    p.add_argument("--user-id", required=True, help="the account's Cognito `sub` (see the docstring)")
    p.add_argument("--clear", action="store_true", help="remove only data this script created")
    p.add_argument("--dry-run", action="store_true", help="show what would be written, write nothing")
    p.add_argument("--with-resumes", action="store_true", help="also upload 3 placeholder resume PDFs to S3")
    p.add_argument("--resume-bucket", help="default: applytic-resumes-<account id>")
    p.add_argument("--table", default=TABLE_NAME)
    p.add_argument("--region", default=REGION)
    p.add_argument("--profile", help="AWS profile name")
    p.add_argument("--yes", action="store_true", help="skip the confirmation prompt")
    args = p.parse_args()

    now = datetime.now(timezone.utc)

    if args.dry_run and not args.clear:
        items, apps, settings = build_dataset(args.user_id, now)
        print(f"[dry run] would write {len(items) + 1} items for user {args.user_id}:")
        counts = {}
        for it in items + [settings]:
            counts[it["entityType"]] = counts.get(it["entityType"], 0) + 1
        for k, v in sorted(counts.items()):
            print(f"  {k:16} {v}")
        print()
        for line in summarize(apps, now):
            print(line)
        return

    session = boto3.Session(profile_name=args.profile, region_name=args.region)
    table = session.resource("dynamodb").Table(args.table)
    s3, bucket = None, None
    if args.with_resumes or args.clear:
        try:
            s3 = session.client("s3")
            bucket = args.resume_bucket or f"applytic-resumes-{session.client('sts').get_caller_identity()['Account']}"
        except Exception as exc:
            if args.with_resumes:
                raise
            s3, bucket = None, None  # --clear still removes the table data
            print(f"Note: skipping S3 cleanup ({exc}). Pass --resume-bucket NAME to include it.")

    if not args.yes:
        action = "REMOVE seeded data from" if args.clear else "WRITE demo data into"
        print(f"About to {action}:  table={args.table}  region={args.region}  user={args.user_id}")
        if input("Type 'yes' to continue: ").strip().lower() != "yes":
            sys.exit("Cancelled.")

    if args.clear:
        removed = clear(table, args.user_id, s3, bucket)
        print("Removed:", ", ".join(f"{v} {k}" for k, v in removed.items()))
        return

    items, apps, settings_msg, uploaded = seed(table, args.user_id, now, s3 if args.with_resumes else None, bucket)
    print(f"Done - wrote {len(items)} items ({len(apps)} applications) and {settings_msg}.")
    if args.with_resumes:
        print(f"Uploaded {uploaded} placeholder resumes to s3://{bucket}/resumes/{args.user_id}/")
    print()
    for line in summarize(apps, now):
        print(line)
    print("\nSign in as that account and refresh. Remove it all later with:  --clear")


if __name__ == "__main__":
    main()

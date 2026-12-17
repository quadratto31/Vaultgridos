import express from "express";
import crypto from "crypto";

const app = express();
app.use(express.json());

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

const PLAN_TO_PROFILE = {
  "1h": "pkg-1h",
  "3h": "pkg-3h",
  "24h": "pkg-24h",
  "inf": "pkg-unlimited",
};

function makeCode(length = 6) {
  return crypto.randomBytes(length).toString("hex").slice(0, length).toUpperCase();
}

async function addMikrotikUser({ username, password, profile, email, plan }) {
  const baseUrl = process.env.MIKROTIK_URL; // např. https://10.10.0.1
  const user = process.env.MIKROTIK_USER;
  const pass = process.env.MIKROTIK_PASS;

  const auth = Buffer.from(`${user}:${pass}`).toString("base64");
  const resp = await fetch(`${baseUrl}/rest/ip/hotspot/user/add`, {
    method: "PUT",
    headers: {
      "Authorization": `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: username,
      password: password,
      profile: profile,
      comment: `email=${email};plan=${plan}`,
    }),
  });

  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`MikroTik chyba ${resp.status}: ${body}`);
  }
}

async function sendEmailCode({ to, username, password, plan }) {
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: process.env.MAIL_FROM,
      to,
      subject: `DIGGER Wi-Fi — kód pro balíček ${plan}`,
      html: `
        <p>Ahoj, tady je tvůj přístup na <strong>DIGGER Wi-Fi</strong>:</p>
        <p><strong>Balíček:</strong> ${plan}<br/>
        <strong>Kód / jméno:</strong> ${username}<br/>
        <strong>Heslo:</strong> ${password}</p>
      `,
    }),
  });

  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`E-mail chyba ${resp.status}: ${body}`);
  }
}

app.get("/", (req, res) => {
  res.send("DIGGER backend bezi");
});

app.post("/api/register-code", async (req, res) => {
  try {
    const { email, plan } = req.body || {};
    if (!email || !email.includes("@")) {
      return res.status(400).json({ error: "Zadej platný e-mail." });
    }
    const profile = PLAN_TO_PROFILE[plan];
    if (!profile) {
      return res.status(400).json({ error: "Neplatný balíček." });
    }

    const username = `DG-${makeCode(6)}`;
    const password = makeCode(6);

    await addMikrotikUser({ username, password, profile, email, plan });
    await sendEmailCode({ to: email, username, password, plan });

    return res.json({
      ok: true,
      message: "Kód vytvořen a odeslán na e-mail.",
      username,
      password,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Nepodařilo se vytvořit kód nebo poslat e-mail." });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log("Listening on port", port));

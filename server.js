const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, "data.json");
const ROOT_DIR = __dirname;
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

function readData() {
  if (!fs.existsSync(DATA_FILE)) {
    const initial = getInitialData();
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }

  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
  } catch {
    const initial = getInitialData();
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function getInitialData() {
  return {
    donors: [
      { id: 1, name: "Ravi Kumar", bloodGroup: "O+", phone: "", lastDonation: "" },
      { id: 2, name: "Meena Patel", bloodGroup: "A+", phone: "", lastDonation: "" },
    ],
    donations: [],
    requests: [],
    inventory: {
      "A+": 500,
      "A-": 0,
      "B+": 300,
      "B-": 0,
      "O+": 200,
      "O-": 50,
      "AB+": 100,
      "AB-": 0,
    },
  };
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function notFound(res) {
  sendJson(res, 404, { error: "Not found" });
}

function badRequest(res, message) {
  sendJson(res, 400, { error: message });
}

function methodNotAllowed(res) {
  sendJson(res, 405, { error: "Method not allowed" });
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function nextId(items) {
  return items.length ? Math.max(...items.map((x) => Number(x.id) || 0)) + 1 : 1;
}

function ensureBloodGroup(group) {
  return BLOOD_GROUPS.includes(group);
}

function safePathname(pathname) {
  const map = {
    "/": "/index.html",
    "/index.html": "/index.html",
    "/style.css": "/style.css",
    "/app.js": "/app.js",
  };
  return map[pathname] || null;
}

function contentType(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".js")) return "application/javascript; charset=utf-8";
  return "text/plain; charset=utf-8";
}

async function handleApi(req, res, url) {
  const data = readData();
  const pathname = url.pathname;
  const method = req.method;

  if (pathname === "/api/health" && method === "GET") {
    return sendJson(res, 200, { status: "ok" });
  }

  if (pathname === "/api/donors") {
    if (method === "GET") return sendJson(res, 200, { items: data.donors });
    if (method === "POST") {
      const body = await parseBody(req);
      const name = String(body.name || "").trim();
      const bloodGroup = String(body.bloodGroup || "").trim();
      const phone = String(body.phone || "").trim();
      const lastDonation = String(body.lastDonation || "").trim();

      if (!name) return badRequest(res, "Name is required.");
      if (!ensureBloodGroup(bloodGroup)) return badRequest(res, "Invalid blood group.");

      const donor = { id: nextId(data.donors), name, bloodGroup, phone, lastDonation };
      data.donors.push(donor);
      writeData(data);
      return sendJson(res, 201, { item: donor });
    }
    return methodNotAllowed(res);
  }

  if (/^\/api\/donors\/\d+$/.test(pathname)) {
    const donorId = Number(pathname.split("/").pop());
    const donorIndex = data.donors.findIndex((d) => d.id === donorId);
    if (donorIndex === -1) return notFound(res);

    if (method === "PUT") {
      const body = await parseBody(req);
      const name = String(body.name || "").trim();
      const bloodGroup = String(body.bloodGroup || "").trim();
      const phone = String(body.phone || "").trim();
      const lastDonation = String(body.lastDonation || "").trim();

      if (!name) return badRequest(res, "Name is required.");
      if (!ensureBloodGroup(bloodGroup)) return badRequest(res, "Invalid blood group.");

      data.donors[donorIndex] = { id: donorId, name, bloodGroup, phone, lastDonation };
      writeData(data);
      return sendJson(res, 200, { item: data.donors[donorIndex] });
    }

    if (method === "DELETE") {
      const donorHasDonations = data.donations.some((don) => Number(don.donorId) === donorId);
      if (donorHasDonations) return badRequest(res, "Cannot delete donor with existing donations.");
      data.donors.splice(donorIndex, 1);
      writeData(data);
      return sendJson(res, 200, { ok: true });
    }

    return methodNotAllowed(res);
  }

  if (pathname === "/api/donations") {
    if (method === "GET") return sendJson(res, 200, { items: data.donations });
    if (method === "POST") {
      const body = await parseBody(req);
      const donorId = body.donorId === null || body.donorId === undefined ? null : Number(body.donorId);
      const date = String(body.date || "").trim();
      const bloodGroup = String(body.bloodGroup || "").trim();
      const quantity = Number(body.quantity);

      if (!date) return badRequest(res, "Date is required.");
      if (!ensureBloodGroup(bloodGroup)) return badRequest(res, "Invalid blood group.");
      if (!Number.isFinite(quantity) || quantity <= 0) return badRequest(res, "Quantity must be greater than zero.");

      if (donorId !== null) {
        const donor = data.donors.find((d) => d.id === donorId);
        if (!donor) return badRequest(res, "Donor not found.");
        if (donor.bloodGroup !== bloodGroup) {
          return badRequest(res, "Donation blood group must match selected donor blood group.");
        }
        donor.lastDonation = date;
      }

      const donation = {
        id: nextId(data.donations),
        donorId,
        date,
        bloodGroup,
        quantity,
        createdAt: new Date().toISOString(),
      };
      data.donations.push(donation);
      data.inventory[bloodGroup] = Number(data.inventory[bloodGroup] || 0) + quantity;
      writeData(data);
      return sendJson(res, 201, { item: donation });
    }
    return methodNotAllowed(res);
  }

  if (pathname === "/api/inventory" && method === "GET") {
    return sendJson(res, 200, { items: data.inventory });
  }

  if (pathname.startsWith("/api/inventory/")) {
    if (method !== "PATCH") return methodNotAllowed(res);

    const bloodGroup = decodeURIComponent(pathname.replace("/api/inventory/", ""));
    if (!ensureBloodGroup(bloodGroup)) return badRequest(res, "Invalid blood group.");

    const body = await parseBody(req);
    const amount = Number(body.amount);
    if (!Number.isFinite(amount)) return badRequest(res, "Amount must be a number.");

    data.inventory[bloodGroup] = Math.max(0, Number(data.inventory[bloodGroup] || 0) + amount);
    writeData(data);
    return sendJson(res, 200, { bloodGroup, quantity: data.inventory[bloodGroup] });
  }

  if (pathname === "/api/requests") {
    if (method === "GET") return sendJson(res, 200, { items: data.requests });
    if (method === "POST") {
      const body = await parseBody(req);
      const hospital = String(body.hospital || "").trim();
      const patient = String(body.patient || "").trim();
      const bloodGroup = String(body.bloodGroup || "").trim();
      const quantity = Number(body.quantity);

      if (!hospital) return badRequest(res, "Hospital/requester is required.");
      if (!patient) return badRequest(res, "Patient is required.");
      if (!ensureBloodGroup(bloodGroup)) return badRequest(res, "Invalid blood group.");
      if (!Number.isFinite(quantity) || quantity <= 0) return badRequest(res, "Quantity must be greater than zero.");

      const request = {
        id: nextId(data.requests),
        hospital,
        patient,
        bloodGroup,
        quantity,
        status: "pending",
        createdAt: new Date().toISOString(),
      };
      data.requests.push(request);
      writeData(data);
      return sendJson(res, 201, { item: request });
    }
    return methodNotAllowed(res);
  }

  if (/^\/api\/requests\/\d+\/allocate$/.test(pathname)) {
    if (method !== "PATCH") return methodNotAllowed(res);

    const parts = pathname.split("/");
    const requestId = Number(parts[3]);
    const request = data.requests.find((r) => r.id === requestId);
    if (!request) return notFound(res);

    if (request.status !== "pending") {
      return badRequest(res, "Only pending requests can be allocated.");
    }
    const available = Number(data.inventory[request.bloodGroup] || 0);
    if (available < Number(request.quantity)) {
      return badRequest(res, "Insufficient inventory for allocation.");
    }

    data.inventory[request.bloodGroup] = available - Number(request.quantity);
    request.status = "allocated";
    request.allocatedAt = new Date().toISOString();
    writeData(data);
    return sendJson(res, 200, { item: request });
  }

  return notFound(res);
}

function handleStatic(req, res, url) {
  const pathname = safePathname(url.pathname);
  if (!pathname) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const filePath = path.join(ROOT_DIR, pathname);
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Failed to load file");
      return;
    }
    res.writeHead(200, { "Content-Type": contentType(filePath) });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    handleStatic(req, res, url);
  } catch (error) {
    if (error.message === "Invalid JSON body") {
      return badRequest(res, "Invalid JSON body.");
    }
    if (error.message === "Payload too large") {
      return sendJson(res, 413, { error: "Payload too large." });
    }
    sendJson(res, 500, { error: "Internal server error." });
  }
});

server.listen(PORT, () => {
  console.log(`Blood bank app running on http://localhost:${PORT}`);
});

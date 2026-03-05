const API_BASE = "/api";
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

const state = {
  donors: [],
  donations: [],
  inventory: {},
  requests: [],
};

const views = document.querySelectorAll(".view");
const navBtns = document.querySelectorAll(".nav-btn");
const donorForm = document.getElementById("donor-form");
const donationForm = document.getElementById("donation-form");
const requestForm = document.getElementById("request-form");

const modal = document.getElementById("modal");
const showAddDonor = document.getElementById("show-add-donor");
const closeModal = document.getElementById("close-modal");
const cancelDonor = document.getElementById("cancel-donor");
const refreshDashboardBtn = document.getElementById("refresh-dashboard");

function escapeHtml(s) {
  if (!s) return "";
  return String(s).replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[m]));
}

function showError(error, fallbackMessage) {
  const message = error && error.message ? error.message : fallbackMessage;
  alert(message || "Something went wrong.");
}

function switchView(viewId) {
  views.forEach((v) => {
    if (v.id === viewId) v.classList.add("active-view");
    else v.classList.remove("active-view");
  });
  navBtns.forEach((btn) => {
    if (btn.dataset.view === viewId) btn.classList.add("active");
    else btn.classList.remove("active");
  });
}

async function api(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data && data.error ? data.error : `Request failed with ${response.status}`;
    throw new Error(message);
  }
  return data;
}

function renderDashboard() {
  document.getElementById("total-donors").textContent = state.donors.length;
  document.getElementById("total-donations").textContent = state.donations.length;
  document.getElementById("total-requests").textContent = state.requests.length;

  const dashboardBody = document.querySelector("#inventory-table-dashboard tbody");
  dashboardBody.innerHTML = "";
  BLOOD_GROUPS.forEach((group) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${group}</td><td>${Number(state.inventory[group] || 0)}</td>`;
    dashboardBody.appendChild(tr);
  });
}

function renderDonors() {
  const tbody = document.querySelector("#donor-table tbody");
  tbody.innerHTML = "";

  state.donors.forEach((d) => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(d.name)}</td>
      <td>${escapeHtml(d.bloodGroup)}</td>
      <td>${escapeHtml(d.phone || "-")}</td>
      <td>${escapeHtml(d.lastDonation || "-")}</td>
    `;
    tbody.appendChild(tr);
  });

  const select = document.getElementById("donation-donor");
  select.innerHTML = `<option value="">-- Select donor (optional) --</option>`;
  state.donors.forEach((d) => {
    const option = document.createElement("option");
    option.value = d.id;
    option.textContent = `${d.name} - ${d.bloodGroup}`;
    select.appendChild(option);
  });
}

function renderInventory() {
  const tbody = document.querySelector("#inventory-table tbody");
  tbody.innerHTML = "";

  BLOOD_GROUPS.forEach((group) => {
    const qty = Number(state.inventory[group] || 0);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${group}</td>
      <td>${qty}</td>
      <td><button class="btn small adjust-btn" data-group="${group}">Adjust</button></td>
    `;
    tbody.appendChild(tr);
  });

  document.querySelectorAll(".adjust-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const group = btn.dataset.group;
      const amountRaw = prompt(`Enter adjustment in ml for ${group}. Use negative to subtract.`, "0");
      if (amountRaw === null) return;
      const amount = Number(amountRaw);
      if (!Number.isFinite(amount)) {
        alert("Invalid number.");
        return;
      }

      try {
        await api(`/inventory/${encodeURIComponent(group)}`, {
          method: "PATCH",
          body: JSON.stringify({ amount }),
        });
        await loadAllData();
      } catch (error) {
        showError(error, "Failed to adjust inventory.");
      }
    });
  });
}

function renderRequests() {
  const tbody = document.querySelector("#requests-table tbody");
  tbody.innerHTML = "";

  state.requests.forEach((r) => {
    const canAllocate = r.status === "pending" && Number(state.inventory[r.bloodGroup] || 0) >= Number(r.quantity);
    const actionButton = canAllocate
      ? `<button class="btn small allocate-btn" data-id="${r.id}">Allocate</button>`
      : "-";

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${escapeHtml(r.hospital)}</td>
      <td>${escapeHtml(r.patient)}</td>
      <td>${escapeHtml(r.bloodGroup)}</td>
      <td>${Number(r.quantity)}</td>
      <td>${escapeHtml(r.status)}</td>
      <td>${actionButton}</td>
    `;
    tbody.appendChild(tr);
  });

  document.querySelectorAll(".allocate-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = Number(btn.dataset.id);
      if (!confirm("Allocate this request now?")) return;
      try {
        await api(`/requests/${id}/allocate`, { method: "PATCH" });
        await loadAllData();
      } catch (error) {
        showError(error, "Unable to allocate request.");
      }
    });
  });
}

function renderAll() {
  renderDashboard();
  renderDonors();
  renderInventory();
  renderRequests();
}

async function loadAllData() {
  const [donors, donations, inventory, requests] = await Promise.all([
    api("/donors"),
    api("/donations"),
    api("/inventory"),
    api("/requests"),
  ]);

  state.donors = donors.items;
  state.donations = donations.items;
  state.inventory = inventory.items;
  state.requests = requests.items;
  renderAll();
}

function openModal() {
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
}

function closeModalFn() {
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden", "true");
  donorForm.reset();
}

function wireEvents() {
  navBtns.forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  showAddDonor.addEventListener("click", openModal);
  closeModal.addEventListener("click", closeModalFn);
  cancelDonor.addEventListener("click", closeModalFn);
  refreshDashboardBtn.addEventListener("click", async () => {
    try {
      await loadAllData();
    } catch (error) {
      showError(error, "Failed to refresh data.");
    }
  });

  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModalFn();
  });

  donorForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = document.getElementById("donor-name").value.trim();
    const bloodGroup = document.getElementById("donor-blood").value;
    const phone = document.getElementById("donor-phone").value.trim();
    const lastDonation = document.getElementById("donor-last").value || "";

    try {
      await api("/donors", {
        method: "POST",
        body: JSON.stringify({ name, bloodGroup, phone, lastDonation }),
      });
      closeModalFn();
      await loadAllData();
      switchView("donors");
    } catch (error) {
      showError(error, "Failed to add donor.");
    }
  });

  donationForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const donorIdRaw = document.getElementById("donation-donor").value;
    const donorId = donorIdRaw ? Number(donorIdRaw) : null;
    const date = document.getElementById("donation-date").value;
    const bloodGroup = document.getElementById("donation-blood").value;
    const quantity = Number(document.getElementById("donation-qty").value);

    try {
      await api("/donations", {
        method: "POST",
        body: JSON.stringify({ donorId, date, bloodGroup, quantity }),
      });
      donationForm.reset();
      await loadAllData();
      switchView("inventory");
    } catch (error) {
      showError(error, "Failed to record donation.");
    }
  });

  document.getElementById("reset-donation").addEventListener("click", () => {
    donationForm.reset();
  });

  requestForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const hospital = document.getElementById("request-hospital").value.trim();
    const patient = document.getElementById("request-patient").value.trim();
    const bloodGroup = document.getElementById("request-blood").value;
    const quantity = Number(document.getElementById("request-qty").value);

    try {
      await api("/requests", {
        method: "POST",
        body: JSON.stringify({ hospital, patient, bloodGroup, quantity }),
      });
      requestForm.reset();
      await loadAllData();
      switchView("requests");
    } catch (error) {
      showError(error, "Failed to create request.");
    }
  });
}

async function bootstrap() {
  wireEvents();
  try {
    await loadAllData();
  } catch (error) {
    showError(error, "Unable to load initial data. Is backend running?");
  }
}

bootstrap();

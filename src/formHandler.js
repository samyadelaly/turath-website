/**
 * TURATH bespoke inquiry form: secure upload + inquiry email.
 */
const MAX_FILES = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

async function requestUploadAuth() {
  const response = await fetch("/api/upload-auth", { method:"GET", headers:{ Accept:"application/json" } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.success) throw new Error(data.error || "File upload is not configured yet.");
  return data;
}

async function uploadAttachments(files) {
  if (!files.length) return [];
  if (files.length > MAX_FILES) throw new Error("Please attach no more than 5 files.");
  for (const file of files) {
    if (!ALLOWED_TYPES.has(file.type)) throw new Error("Only JPG, PNG, WEBP and PDF files are accepted.");
    if (file.size > MAX_FILE_SIZE) throw new Error("Each file must be 10 MB or smaller.");
  }
  const auth = await requestUploadAuth();
  const uploaded = [];
  for (const file of files) {
    const payload = new FormData();
    payload.append("file", file);
    payload.append("fileName", file.name);
    payload.append("publicKey", auth.publicKey);
    payload.append("token", auth.token);
    payload.append("expire", String(auth.expire));
    payload.append("signature", auth.signature);
    payload.append("useUniqueFileName", "true");
    payload.append("folder", "/turath-inquiries");
    const response = await fetch("https://upload.imagekit.io/api/v1/files/upload", { method:"POST", body:payload });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.url) throw new Error(result.message || "A file could not be uploaded. Please try again.");
    uploaded.push({ name:file.name, url:result.url });
  }
  return uploaded;
}

export async function submitInquiry(formData) {
  const response = await fetch("/api/contact", {
    method:"POST",
    headers:{ "Content-Type":"application/json", "Accept":"application/json" },
    body:JSON.stringify(formData)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.success) throw new Error(result.error || "We could not send your inquiry. Please try again.");
  return { success:true, message:result.message || "Thank you for your inquiry. Our team will review your request and get back to you soon." };
}

export function setupFormHandler(formElement, options = {}) {
  if (!formElement) return;
  const submitButton = options.submitButton || formElement.querySelector('button[type="submit"]');
  const status = formElement.querySelector("[data-form-status]");
  const fileInput = formElement.querySelector("#attachments");
  const fileList = formElement.querySelector("#attachment-list");
  const showStatus = (message, isError = false) => {
    if (!status) return;
    status.textContent = message;
    status.classList.add("is-visible");
    status.classList.toggle("is-error", isError);
  };
  if (fileInput && fileList) {
    fileInput.addEventListener("change", () => {
      fileList.innerHTML = "";
      const files = Array.from(fileInput.files || []);
      if (files.length > MAX_FILES) {
        fileInput.value = "";
        showStatus("Please select no more than 5 files.", true);
        return;
      }
      for (const file of files) {
        const item = document.createElement("li");
        item.textContent = file.name + " · " + (file.size / 1024 / 1024).toFixed(1) + " MB";
        fileList.appendChild(item);
      }
      if (status) { status.textContent = ""; status.classList.remove("is-visible","is-error"); }
    });
  }
  formElement.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!formElement.reportValidity()) return;
    if (status) { status.textContent=""; status.classList.remove("is-visible","is-error"); }
    if (submitButton) { submitButton.disabled=true; submitButton.textContent="SENDING..."; }
    try {
      const files = Array.from(fileInput?.files || []);
      const attachments = await uploadAttachments(files);
      const data = {
        fullName:formElement.querySelector("#fullName")?.value.trim() || "",
        company:formElement.querySelector("#company")?.value.trim() || "",
        email:formElement.querySelector("#email")?.value.trim() || "",
        phone:formElement.querySelector("#phone")?.value.trim() || "",
        material:formElement.querySelector("#material")?.value || "",
        message:formElement.querySelector("#message")?.value.trim() || "",
        attachments
      };
      const result = await submitInquiry(data);
      if (typeof window.fbq === "function") window.fbq("track","Lead",{content_name:"Bespoke Manufacturing Inquiry",content_category:data.material || "Bespoke Metalwork"});
      if (typeof window.gtag === "function") window.gtag("event","generate_lead",{event_category:"Bespoke Form",event_label:data.material || "General"});
      formElement.reset();
      if (fileList) fileList.innerHTML="";
      formElement.querySelectorAll("input,select,textarea,button").forEach((element)=>{ element.disabled=true; });
      showStatus(result.message || "Thank you for your inquiry. Our team will review your request and get back to you soon.");
      if (submitButton) submitButton.textContent="INQUIRY SENT";
    } catch (error) {
      console.error("[TURATH inquiry]",error);
      showStatus(error.message || "We could not send your inquiry. Please try again.",true);
      if (submitButton) { submitButton.disabled=false; submitButton.textContent="SUBMIT INQUIRY"; }
    }
  });
}

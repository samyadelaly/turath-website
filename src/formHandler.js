/**
 * TURATH bespoke inquiry form: reference link + inquiry email.
 */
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
  const showStatus = (message, isError = false) => {
    if (!status) return;
    status.textContent = message;
    status.classList.add("is-visible");
    status.classList.toggle("is-error", isError);
  };
  formElement.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!formElement.reportValidity()) return;
    if (status) { status.textContent=""; status.classList.remove("is-visible","is-error"); }
    if (submitButton) { submitButton.disabled=true; submitButton.textContent="SENDING..."; }
    try {
      const data = {
        fullName:formElement.querySelector("#fullName")?.value.trim() || "",
        company:formElement.querySelector("#company")?.value.trim() || "",
        email:formElement.querySelector("#email")?.value.trim() || "",
        phone:formElement.querySelector("#phone")?.value.trim() || "",
        material:formElement.querySelector("#material")?.value || "",
        message:formElement.querySelector("#message")?.value.trim() || "",
        referenceUrl:formElement.querySelector("#referenceUrl")?.value.trim() || ""
      };
      const result = await submitInquiry(data);
      if (typeof window.fbq === "function") window.fbq("track","Lead",{content_name:"Bespoke Manufacturing Inquiry",content_category:data.material || "Bespoke Metalwork"});
      if (typeof window.gtag === "function") window.gtag("event","generate_lead",{event_category:"Bespoke Form",event_label:data.material || "General"});
      formElement.reset();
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

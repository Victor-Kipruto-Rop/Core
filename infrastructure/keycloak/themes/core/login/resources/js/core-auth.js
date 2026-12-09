(() => {
  const themeToggle = document.querySelector("[data-theme-toggle]");
  const themes = ["dark", "light", "system"];
  const nextTheme = (preference) =>
    themes[(themes.indexOf(preference) + 1) % themes.length];
  const getCookieTheme = () =>
    document.cookie.match(/(?:^|; )core-theme=(dark|light|system)(?:;|$)/)?.[1];
  const getPreference = () => {
    try {
      return (
        getCookieTheme() || localStorage.getItem("core-auth-theme") || "dark"
      );
    } catch {
      return getCookieTheme() || "dark";
    }
  };
  const resolveTheme = (preference) =>
    preference === "system"
      ? matchMedia("(prefers-color-scheme: light)").matches
        ? "light"
        : "dark"
      : preference;
  const applyTheme = (preference, persist = false) => {
    const selected = themes.includes(preference) ? preference : "dark";
    const resolved = resolveTheme(selected);
    document.documentElement.classList.remove("dark", "light");
    document.documentElement.classList.add(resolved);
    document.documentElement.dataset.themePreference = selected;
    if (themeToggle) {
      themeToggle.dataset.themePreference = selected;
      themeToggle.setAttribute(
        "aria-label",
        `Current theme: ${selected}. Activate to use ${nextTheme(selected)} theme.`,
      );
    }
    themeToggle?.setAttribute("title", `Theme: ${selected}`);
    if (!persist) return;
    try {
      localStorage.setItem("core-auth-theme", selected);
    } catch {
      // Cookie persistence still works when local storage is unavailable.
    }
    document.cookie = `core-theme=${selected}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  };

  applyTheme(getPreference());
  themeToggle?.addEventListener("click", () => {
    applyTheme(
      nextTheme(document.documentElement.dataset.themePreference),
      true,
    );
  });
  const systemTheme = matchMedia("(prefers-color-scheme: light)");
  const onSystemThemeChange = () => {
    if (document.documentElement.dataset.themePreference === "system") {
      applyTheme("system");
    }
  };
  if (typeof systemTheme.addEventListener === "function") {
    systemTheme.addEventListener("change", onSystemThemeChange);
  } else if (typeof systemTheme.addListener === "function") {
    systemTheme.addListener(onSystemThemeChange);
  }

  document.querySelectorAll("[data-dismiss-notice]").forEach((button) => {
    button.addEventListener("click", () => {
      button.closest(".core-auth-notice")?.remove();
    });
  });

  document.querySelectorAll("[data-auth-restart]").forEach((link) => {
    link.addEventListener("click", () => {
      link.setAttribute("aria-busy", "true");
      const label = link.querySelector("[data-recovery-label]");
      if (label?.dataset.loadingLabel) {
        label.textContent = label.dataset.loadingLabel;
      }
    });
  });

  const network = document.querySelector("[data-auth-network]");
  const visual = document.querySelector(".core-auth-visual");
  const motionButton = document.querySelector("[data-motion-toggle]");
  const motionLabel = document.querySelector("[data-motion-label]");
  const motionIcon = document.querySelector("[data-motion-icon]");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const compactViewport = matchMedia("(max-width: 600px)");
  const readMotionPreference = () => {
    const cookiePreference = document.cookie.match(
      /(?:^|; )core-auth-motion=(paused|playing)(?:;|$)/,
    )?.[1];
    try {
      return (
        cookiePreference ||
        (localStorage.getItem("core-auth-motion") === "paused"
          ? "paused"
          : "playing")
      );
    } catch {
      return cookiePreference || "playing";
    }
  };
  const persistMotionPreference = (preference) => {
    document.documentElement.dataset.motionPreference = preference;
    try {
      localStorage.setItem("core-auth-motion", preference);
    } catch {
      // Cookie persistence still works when local storage is unavailable.
    }
    document.cookie = `core-auth-motion=${preference}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  };
  let manuallyPaused = readMotionPreference() === "paused";
  let flowIndex = 0;
  let flowTimer = 0;
  let flowDeadline = 0;
  let flowRemaining = 0;
  let flowCallback = null;
  const travelDuration = 3800;
  const flowNodes = network
    ? Array.from(network.querySelectorAll("[data-flow-node]"))
    : [];
  const flowHub = network?.querySelector("[data-flow-hub]");
  const flowSources = flowNodes.filter((node) =>
    node.getAttribute("data-flow-node")?.startsWith("source-"),
  );
  const flowDestinations = flowNodes.filter((node) =>
    node.getAttribute("data-flow-node")?.startsWith("destination-"),
  );
  const pauseFlowTimer = () => {
    if (!flowTimer) return;
    window.clearTimeout(flowTimer);
    flowRemaining = Math.max(0, flowDeadline - performance.now());
    flowTimer = 0;
  };
  const resumeFlowTimer = () => {
    if (flowTimer || !flowCallback || isMotionBlocked()) return;
    flowDeadline = performance.now() + flowRemaining;
    flowTimer = window.setTimeout(() => {
      flowTimer = 0;
      flowRemaining = 0;
      const callback = flowCallback;
      flowCallback = null;
      callback?.();
    }, flowRemaining);
  };
  const scheduleFlowStep = (callback, delay) => {
    if (flowTimer) window.clearTimeout(flowTimer);
    flowCallback = callback;
    flowRemaining = delay;
    resumeFlowTimer();
  };
  const beginParticle = (direction, index) => {
    const particle = network?.querySelector(
      `[data-flow-particle="${direction}"]`,
    );
    const animation = particle?.querySelector("animateMotion");
    const motionPath = animation?.querySelector("mpath");
    if (!particle || !animation || !motionPath) return null;
    motionPath.setAttribute("href", `#core-${direction}-${index}`);
    particle.classList.add("is-visible");
    if (typeof animation.beginElement === "function") animation.beginElement();
    return particle;
  };
  const isMotionBlocked = () =>
    manuallyPaused ||
    reducedMotion.matches ||
    compactViewport.matches ||
    document.hidden;
  const runFlow = () => {
    if (
      !network ||
      !flowHub ||
      flowSources.length !== flowDestinations.length
    ) {
      return;
    }
    const count = flowSources.length;
    if (!count) return;
    const index = flowIndex % count;
    const source = flowSources[index];
    const destination = flowDestinations[index];
    const ingress = network.querySelector(
      `[data-flow-trace="ingress-${index}"]`,
    );
    const egress = network.querySelector(`[data-flow-trace="egress-${index}"]`);
    if (!source || !destination || !ingress || !egress) return;

    source.classList.add("is-active");
    ingress.classList.add("is-active");
    const incomingParticle = beginParticle("ingress", index);
    scheduleFlowStep(() => {
      source.classList.remove("is-active");
      ingress.classList.remove("is-active");
      incomingParticle?.classList.remove("is-visible");
      flowHub.classList.add("is-active");
      egress.classList.add("is-active");
      const outgoingParticle = beginParticle("egress", index);
      scheduleFlowStep(() => {
        flowHub.classList.remove("is-active");
        egress.classList.remove("is-active");
        outgoingParticle?.classList.remove("is-visible");
        destination.classList.add("is-active");
        scheduleFlowStep(() => {
          destination.classList.remove("is-active");
          flowIndex = (index + 1) % count;
          scheduleFlowStep(runFlow, 650);
        }, 520);
      }, travelDuration);
    }, travelDuration);
  };
  const syncMotion = () => {
    const shouldPause = isMotionBlocked();
    network?.classList.toggle("core-motion-paused", shouldPause);
    visual?.classList.toggle("core-motion-paused", shouldPause);
    if (typeof network?.pauseAnimations === "function") {
      if (shouldPause) network.pauseAnimations();
      else network.unpauseAnimations();
    }
    if (shouldPause) pauseFlowTimer();
    else resumeFlowTimer();
    if (motionButton) {
      motionButton.disabled = reducedMotion.matches || compactViewport.matches;
      motionButton.setAttribute("aria-pressed", String(shouldPause));
      motionButton.setAttribute(
        "aria-label",
        reducedMotion.matches
          ? "Motion disabled by your reduced motion preference"
          : shouldPause
            ? "Resume motion"
            : "Pause motion",
      );
    }
    if (motionLabel) {
      motionLabel.textContent = reducedMotion.matches
        ? "Motion reduced"
        : shouldPause
          ? "Play motion"
          : "Pause motion";
    }
    if (motionIcon) motionIcon.textContent = shouldPause ? "▶" : "Ⅱ";
  };
  motionButton?.addEventListener("click", () => {
    manuallyPaused = !manuallyPaused;
    persistMotionPreference(manuallyPaused ? "paused" : "playing");
    syncMotion();
  });
  document.addEventListener("visibilitychange", syncMotion);
  if (typeof reducedMotion.addEventListener === "function") {
    reducedMotion.addEventListener("change", syncMotion);
    compactViewport.addEventListener("change", syncMotion);
  } else {
    reducedMotion.addListener(syncMotion);
    compactViewport.addListener(syncMotion);
  }
  const cleanupMotion = (event) => {
    if (event.persisted) return;
    if (flowTimer) window.clearTimeout(flowTimer);
    flowCallback = null;
    document.removeEventListener("visibilitychange", syncMotion);
    if (typeof reducedMotion.removeEventListener === "function") {
      reducedMotion.removeEventListener("change", syncMotion);
      compactViewport.removeEventListener("change", syncMotion);
    } else {
      reducedMotion.removeListener(syncMotion);
      compactViewport.removeListener(syncMotion);
    }
    window.removeEventListener("pagehide", cleanupMotion);
  };
  window.addEventListener("pagehide", cleanupMotion);
  scheduleFlowStep(runFlow, 620);
  syncMotion();

  const loginForm = document.querySelector("#kc-form-login");
  if (loginForm) {
    loginForm.removeAttribute("novalidate");
    const username = loginForm.querySelector('input[name="username"]');
    const password = loginForm.querySelector('input[name="password"]');
    if (username) username.placeholder = "name@company.com";
    if (password) {
      password.placeholder = "Enter your password";
      password.autocomplete = "current-password";
    }
    username?.setAttribute("autocomplete", "username");
    loginForm
      .querySelectorAll('input[name="username"], input[name="password"]')
      .forEach((input) => input.setAttribute("required", ""));
  }

  const registrationForm = document.querySelector("#kc-register-form");
  if (registrationForm) {
    const field = (name) =>
      registrationForm.querySelector(`input[name="${name}"]`);
    const group = (name) => field(name)?.closest(".pf-v5-c-form__group");
    const username = field("username");
    const email = field("email");
    const firstName = field("firstName");
    const lastName = field("lastName");
    const password = field("password");
    const passwordConfirmValue = field("password-confirm");
    const nameGroup = group("firstName");
    const emailGroup = group("email");
    const lastNameGroup = group("lastName");
    const usernameGroup = group("username");
    const passwordGroup = group("password");

    const setLabel = (name, value) => {
      const label = group(name)?.querySelector(".pf-v5-c-form__label-text");
      if (label) label.textContent = value;
    };

    if (firstName && nameGroup) {
      setLabel("firstName", lastName ? "Full name" : "First name");
      firstName.placeholder = lastName
        ? "Enter your full name"
        : "Enter your first name";
      firstName.autocomplete = "name";
      firstName.required = true;
      firstName.setAttribute("spellcheck", "false");
    }
    if (lastName) {
      lastName.placeholder = "Enter your last name";
      lastName.autocomplete = "family-name";
      lastName.required = false;
    }
    if (email && emailGroup) {
      setLabel("email", "Work email address");
      email.type = "email";
      email.placeholder = "name@company.com";
      email.autocomplete = "email";
      email.required = true;
      email.setAttribute("spellcheck", "false");
    }
    if (username) {
      username.placeholder = "Choose a username";
      username.autocomplete = "username";
      username.required = false;
    }
    if (password && passwordGroup) {
      password.placeholder = "Create a password";
      password.required = true;
      password.autocomplete = "new-password";
    }
    const passwordRequirements = document.createElement("p");
    passwordRequirements.className = "core-password-requirements";
    passwordRequirements.textContent =
      "Use 12 or more characters, including uppercase and lowercase letters and a number.";
    if (usernameGroup) usernameGroup.hidden = true;
    if (emailGroup) emailGroup.hidden = false;
    if (lastNameGroup) lastNameGroup.hidden = true;

    if (nameGroup && emailGroup && passwordGroup) {
      registrationForm.prepend(nameGroup);
      nameGroup.insertAdjacentElement("afterend", emailGroup);
      emailGroup.insertAdjacentElement("afterend", passwordGroup);
      const buttonContainer =
        registrationForm.querySelector("#kc-form-buttons");
      if (buttonContainer) {
        registrationForm.insertBefore(passwordGroup, buttonContainer);
      }
    }
    if (passwordGroup) {
      passwordGroup.insertAdjacentElement("afterend", passwordRequirements);
    }

    if (firstName && lastName) {
      const nameParts = () =>
        firstName.value.trim().split(/\s+/).filter(Boolean);
      const validateName = () => {
        firstName.setCustomValidity(
          nameParts().length > 1 ? "" : "Enter your first and last name.",
        );
      };
      firstName.addEventListener("input", validateName);
      validateName();
    }

    registrationForm.removeAttribute("novalidate");
    registrationForm.addEventListener("submit", () => {
      if (password && passwordConfirmValue) {
        passwordConfirmValue.value = password.value;
      }
      if (firstName && lastName) {
        const [givenName, ...familyName] = firstName.value
          .trim()
          .split(/\s+/)
          .filter(Boolean);
        firstName.value = givenName ?? "";
        lastName.value = familyName.join(" ");
      }
      if (email) {
        if (username) username.value = email.value.trim();
      }
    });
  }

  const otpForm = document.querySelector("#kc-otp-login-form");
  if (otpForm) {
    const otpDigits = Array.from(otpForm.querySelectorAll("[data-otp-digit]"));
    const otpValue = otpForm.querySelector("#otp");
    const syncOtp = () => {
      if (!otpValue) return;
      otpValue.value = otpDigits.map((input) => input.value).join("");
    };
    const fillOtp = (value) => {
      const digits = value.replace(/\D/g, "").slice(0, otpDigits.length);
      otpDigits.forEach((digit, index) => {
        digit.value = digits[index] ?? "";
      });
      syncOtp();
      otpDigits[
        Math.max(0, Math.min(digits.length, otpDigits.length) - 1)
      ]?.focus();
    };

    otpDigits.forEach((input, index) => {
      input.addEventListener("input", () => {
        const entered = input.value.replace(/\D/g, "");
        if (entered.length > 1) {
          fillOtp(entered);
          return;
        }
        input.value = entered.slice(-1);
        syncOtp();
        if (input.value && index < otpDigits.length - 1) {
          otpDigits[index + 1].focus();
        }
      });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Backspace" && !input.value && index > 0) {
          otpDigits[index - 1].focus();
          otpDigits[index - 1].value = "";
          syncOtp();
        }
        if (event.key === "ArrowLeft" && index > 0) {
          event.preventDefault();
          otpDigits[index - 1].focus();
        }
        if (event.key === "ArrowRight" && index < otpDigits.length - 1) {
          event.preventDefault();
          otpDigits[index + 1].focus();
        }
      });
      input.addEventListener("paste", (event) => {
        event.preventDefault();
        const digits = event.clipboardData?.getData("text");
        if (!digits) return;
        fillOtp(digits);
      });
    });

    otpForm.addEventListener("submit", (event) => {
      syncOtp();
      if (!otpValue || otpValue.value.length !== 6) {
        event.preventDefault();
        otpDigits[0]?.focus();
      }
    });
  }

  const resetPasswordForm = document.querySelector("#kc-reset-password-form");
  if (resetPasswordForm) {
    const username = resetPasswordForm.querySelector('input[name="username"]');
    const label =
      username
        ?.closest(".pf-v5-c-form__group")
        ?.querySelector(".pf-v5-c-form__label-text")
        ?.textContent?.trim()
        .toLowerCase() ?? "";
    if (username) {
      username.placeholder =
        label.includes("email") && !label.includes("username")
          ? "name@company.com"
          : "Enter your email or username";
      username.autocomplete = "username";
    }
  }

  document
    .querySelectorAll('input[name="password-new"]')
    .forEach((input) => (input.placeholder = "Enter your new password"));
  document
    .querySelectorAll('input[name="password-confirm"]')
    .forEach((input) => {
      input.placeholder = input.closest("#kc-passwd-update-form")
        ? "Re-enter your new password"
        : "Re-enter your password";
    });
  document
    .querySelectorAll('input[name="recoveryCodeInput"]')
    .forEach((input) => (input.placeholder = "Enter your recovery code"));
  document
    .querySelectorAll('input[name="totp"]')
    .forEach((input) => (input.placeholder = "Enter authenticator code"));

  const profilePlaceholders = {
    firstName: "Enter your first name",
    lastName: "Enter your last name",
    email: "name@company.com",
    username: "Enter username",
  };
  document.querySelectorAll("input[name]").forEach((input) => {
    const placeholder = profilePlaceholders[input.name];
    if (placeholder && !input.placeholder) input.placeholder = placeholder;
  });

  const passwordUpdateForm = document.querySelector("#kc-passwd-update-form");
  const passwordUpdateField = passwordUpdateForm?.querySelector(
    'input[name="password-new"]',
  );
  if (passwordUpdateField) {
    const passwordUpdateGroup = passwordUpdateField.closest(
      ".pf-v5-c-form__group",
    );
    if (
      passwordUpdateGroup &&
      !passwordUpdateGroup.nextElementSibling?.classList?.contains(
        "core-password-requirements",
      )
    ) {
      const requirements = document.createElement("p");
      requirements.className = "core-password-requirements";
      requirements.textContent =
        "Use 12 or more characters, including uppercase and lowercase letters and a number.";
      passwordUpdateGroup.insertAdjacentElement("afterend", requirements);
    }
  }

  document
    .querySelectorAll(".pf-v5-c-form-control.pf-m-error input")
    .forEach((input) => input.setAttribute("aria-invalid", "true"));

  document.querySelectorAll(".pf-v5-c-input-group").forEach((group) => {
    const input = group.querySelector(
      'input[type="password"], input[type="text"]',
    );
    const button = group.querySelector("button");
    if (!input || !button) return;
    if (!input.id && input.name) input.id = input.name;
    button.type = "button";
    button.setAttribute("aria-controls", input.id || "");
    const syncVisibilityLabel = () => {
      const visible = input.type === "text";
      button.setAttribute(
        "aria-label",
        visible ? "Hide password" : "Show password",
      );
      button.setAttribute("title", visible ? "Hide password" : "Show password");
    };
    syncVisibilityLabel();
    button.addEventListener("click", () => {
      window.requestAnimationFrame(syncVisibilityLabel);
    });
  });

  const submitStates = [
    ["#kc-form-login", "Signing in…"],
    ["#kc-register-form", "Creating account…"],
    ["#kc-reset-password-form", "Sending recovery link…"],
    ["#kc-passwd-update-form", "Updating password…"],
    ["#kc-otp-login-form", "Verifying code…"],
    ["#kc-totp-settings-form", "Completing setup…"],
  ];
  submitStates.forEach(([selector, label]) => {
    const form = document.querySelector(selector);
    if (!form) return;
    if (selector === "#kc-reset-password-form") {
      const username = form.querySelector('input[name="username"]');
      username?.setAttribute("required", "");
    }
    let submitting = false;
    form.addEventListener("submit", (event) => {
      if (event.defaultPrevented || !form.checkValidity()) return;
      if (submitting) {
        event.preventDefault();
        return;
      }
      submitting = true;
      form.setAttribute("aria-busy", "true");
      const submit = form.querySelector(
        'button[type="submit"], input[type="submit"]',
      );
      if (!submit) return;
      submit.setAttribute("aria-busy", "true");
      submit.setAttribute("aria-label", label);
      submit.disabled = true;
      const visibleLabel = submit.querySelector("[data-submit-label]");
      if (visibleLabel) visibleLabel.textContent = label;
    });
  });

  syncMotion();
})();

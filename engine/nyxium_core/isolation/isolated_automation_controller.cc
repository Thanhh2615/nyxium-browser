#include "nyxium_core/isolation/isolated_automation_controller.h"

#include <cmath>

#include "nyxium_core/base/crypto_codec.h"

namespace nyxium::iso {
namespace {

std::string_view ExtractBearerToken(std::string_view raw) {
  constexpr std::string_view kPrefix = "Bearer ";
  if (raw.size() >= kPrefix.size() &&
      base::ToLowerAscii(raw.substr(0U, kPrefix.size())) == "bearer ") {
    return raw.substr(kPrefix.size());
  }
  return raw;
}

}  // namespace

IsolatedAutomationController::IsolatedAutomationController(std::string expected_token,
                                                           net::UrlPolicyOptions policy,
                                                           std::vector<std::string> allowed_origins)
    : expected_token_(std::move(expected_token)),
      policy_(policy),
      allowed_origins_(std::move(allowed_origins)) {}

AutomationResult IsolatedAutomationController::AuthorizeAndDispatch(
    std::string_view bearer_header_or_token,
    const AutomationCommand& cmd,
    const net::DnsResolveFn& dns_fn,
    std::string_view origin) const {
  AutomationResult res;
  res.executed_world = cmd.target_world;

  const std::string_view provided = ExtractBearerToken(bearer_header_or_token);
  if (expected_token_.size() < 32U || !base::ConstantTimeEquals(provided, expected_token_)) {
    res.allowed = false;
    res.status_code = 401;
    res.reason = "unauthorized";
    return res;
  }

  bool origin_ok = allowed_origins_.empty() ? origin.empty() : false;
  if (!allowed_origins_.empty()) {
    for (const auto& allowed : allowed_origins_) {
      if (!origin.empty() && origin == allowed) {
        origin_ok = true;
        break;
      }
    }
  }
  if (!origin_ok) {
    res.allowed = false;
    res.status_code = 403;
    res.reason = "forbidden_origin";
    return res;
  }

  if (cmd.has_coords && (!std::isfinite(cmd.x) || !std::isfinite(cmd.y))) {
    res.allowed = false;
    res.status_code = 400;
    res.reason = "non_finite_coordinates";
    return res;
  }

  if (cmd.target_world == ExecutionWorld::kPageMain) {
    res.allowed = false;
    res.status_code = 403;
    res.reason = "forbidden_page_world_escalation";
    return res;
  }

  if (cmd.target_world == ExecutionWorld::kBrowserPrivileged &&
      (cmd.method == "Runtime.evaluate" || !cmd.expression.empty())) {
    res.allowed = false;
    res.status_code = 403;
    res.reason = "forbidden_privileged_eval";
    return res;
  }

  const bool is_nav = !cmd.url.empty() || cmd.method == "Page.navigate" ||
                      cmd.method == "Target.createTarget" || cmd.method == "navigate";
  if (is_nav) {
    const auto ssrf = net::ValidateDestinationUrl(cmd.url, policy_, dns_fn);
    if (!ssrf.allowed) {
      res.allowed = false;
      res.status_code = 403;
      res.reason = ssrf.reason;
      return res;
    }
  }

  res.allowed = true;
  res.status_code = 200;
  res.leaked_to_page_main = false;
  return res;
}

}  // namespace nyxium::iso

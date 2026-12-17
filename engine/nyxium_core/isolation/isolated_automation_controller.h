#ifndef NYXIUM_CORE_ISOLATION_ISOLATED_AUTOMATION_CONTROLLER_H_
#define NYXIUM_CORE_ISOLATION_ISOLATED_AUTOMATION_CONTROLLER_H_

#include <string>
#include <string_view>
#include <vector>

#include "nyxium_core/net/ssrf_guard.h"

namespace nyxium::iso {

enum class ExecutionWorld {
  kPageMain,
  kIsolatedUtility,
  kBrowserPrivileged,
};

struct AutomationCommand {
  std::string method;
  std::string url;
  std::string expression;
  ExecutionWorld target_world = ExecutionWorld::kIsolatedUtility;
  bool has_coords = false;
  double x = 0.0;
  double y = 0.0;
};

struct AutomationResult {
  bool allowed = false;
  int status_code = 403;
  std::string reason;
  ExecutionWorld executed_world = ExecutionWorld::kIsolatedUtility;
  bool leaked_to_page_main = false;
};

// Enforces constant-time bearer loopback authorization, strict Origin checks,
// finite coordinate validation, isolated utility execution worlds, and SSRF validation.
class IsolatedAutomationController {
 public:
  explicit IsolatedAutomationController(std::string expected_token,
                                          net::UrlPolicyOptions policy = {},
                                          std::vector<std::string> allowed_origins = {});

  AutomationResult AuthorizeAndDispatch(std::string_view bearer_header_or_token,
                                        const AutomationCommand& cmd,
                                        const net::DnsResolveFn& dns_fn = nullptr,
                                        std::string_view origin = "") const;

 private:
  std::string expected_token_;
  net::UrlPolicyOptions policy_;
  std::vector<std::string> allowed_origins_;
};

}  // namespace nyxium::iso

#endif  // NYXIUM_CORE_ISOLATION_ISOLATED_AUTOMATION_CONTROLLER_H_

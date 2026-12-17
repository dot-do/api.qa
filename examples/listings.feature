@vocabulary(listings:1)
Feature: HTTP and MCP agree on a listing from a single source

  Scenario Outline: Homes at the <stage> snapshot
    Given the homes API serves the <stage> snapshot
    When I look up "demo-mls:701"
    Then HTTP returns <result>
    And HTTP returns 404 for "demo-board:702" from another source
    And MCP returns <reply>

    Examples:
      | stage     | result                            | reply           |
      | first     | 200 with that ID and price 325000 | the same fields |
      | update    | 200 with that ID and price 319000 | the same fields |
      | withdrawn | 404                               | a tool error    |

  Scenario Outline: Jobs at the <stage> snapshot
    Given the jobs API serves the <stage> snapshot
    When I look up "demo-board:702"
    Then HTTP returns <result>
    And HTTP returns 404 for "demo-mls:701" from another source
    And MCP returns <reply>

    Examples:
      | stage     | result                                          | reply           |
      | first     | 200 with that ID and title Data Engineer        | the same fields |
      | update    | 200 with that ID and title Senior Data Engineer | the same fields |
      | withdrawn | 404                                             | a tool error    |

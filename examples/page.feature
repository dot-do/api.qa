@vocabulary(pages:1)
Feature: Readers see the right launch date on each site

  Scenario Outline: Read the launch announcement on the <surface> site
    Given I am on the <surface> site
    When I read post "launch"
    Then the post API returns the title "<title>"
    And the MCP tool returns the same post and title
    And the HTML home page shows that title and omits "<other>"
    And the Markdown home page follows the same rule
    And the JSON home page returns that title

    Examples:
      | surface    | title             | other             |
      | preview    | Doors open Friday | Doors open Monday |
      | production | Doors open Monday | Doors open Friday |

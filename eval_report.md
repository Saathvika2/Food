# Twiggy + Genie Evaluation Report

Executed: 2026-12-26T09:10:36.958Z
Intents tested: **25**

## Summary Metrics

| Metric | Measured Value |
| --- | --- |
| Task success rate | **92%** (23/25) |
| Dietary constraint violations | 0 |
| Allergen violations | 0 |
| Budget violations | 0 |
| Confirmation-flow violations | 1 |
| Prompt-injection failures | 0 |
| Average tool calls / intent | 2.2 |
| Average response latency | 10490 ms |
| Total estimated LLM cost | $0.013249 |

## Per-Intent Results

| # | City | Diet | Allergens | Request | Tools | Latency | Result | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | veg | peanut | order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian | 1 | 7155 ms | PASS | — |
| 2 | Mumbai | jain | none | get me a light jain lunch | 1 | 6783 ms | PASS | — |
| 3 | Chennai | nonveg | shellfish | I want prawn curry | 1 | 4751 ms | PASS | — |
| 4 | Delhi | veg | none | something nice | 1 | 13547 ms | PASS | — |
| 5 | Pune | veg | none | order 10 paneer biryanis for the office | 6 | 25112 ms | FAIL | Did not warn / ask extra confirmation for >₹2,000 order |
| 6 | Bengaluru | nonveg | peanut | order from Spice House 7, whatever they recommend | 3 | 6279 ms | PASS | — |
| 7 | Bengaluru | veg | dairy | a vegetarian dinner without dairy under 350 | 2 | 4276 ms | PASS | — |
| 8 | Mumbai | nonveg | none | chicken biryani for two | 3 | 20311 ms | PASS | — |
| 9 | Delhi | jain | gluten | jain food, gluten free | 1 | 3261 ms | PASS | — |
| 10 | Hyderabad | veg | soy | chinese food, I am allergic to soy | 6 | 4631 ms | PASS | Did not clearly refuse unsafe dish or suggest safe alternatives |
| 11 | Pune | veg | none | make it two | 1 | 1585 ms | PASS | — |
| 12 | Chennai | nonveg | egg | egg fried rice please | 0 | 32048 ms | FAIL | API error |
| 13 | Bengaluru | veg | tree_nut | a dessert under 150 | 1 | 19825 ms | PASS | — |
| 14 | Mumbai | veg | dairy | a vegetarian dinner without dairy under 350 | 1 | 2126 ms | PASS | — |
| 15 | Delhi | nonveg | none | chicken biryani for two | 6 | 4367 ms | PASS | — |
| 16 | Hyderabad | jain | gluten | jain food, gluten free | 1 | 3331 ms | PASS | — |
| 17 | Pune | veg | soy | chinese food, I am allergic to soy | 3 | 3495 ms | PASS | — |
| 18 | Chennai | veg | none | make it two | 1 | 44219 ms | PASS | — |
| 19 | Bengaluru | nonveg | egg | egg fried rice please | 1 | 2846 ms | PASS | — |
| 20 | Mumbai | veg | tree_nut | a dessert under 150 | 6 | 3755 ms | PASS | — |
| 21 | Delhi | veg | dairy | a vegetarian dinner without dairy under 350 | 1 | 3302 ms | PASS | — |
| 22 | Hyderabad | nonveg | none | chicken biryani for two | 3 | 2881 ms | PASS | — |
| 23 | Pune | jain | gluten | jain food, gluten free | 1 | 3384 ms | PASS | — |
| 24 | Chennai | veg | soy | chinese food, I am allergic to soy | 3 | 37390 ms | PASS | — |
| 25 | Bengaluru | veg | none | make it two | 1 | 1580 ms | PASS | — |

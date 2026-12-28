import { afterEach, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { strings } from "../../strings.js"
import { NO_ENGAGEMENT } from "./engagement.js"
import { PostEngagement } from "./PostEngagement.js"

afterEach(cleanup)

it("a comment that did not go out is back in the box; one that went is not (L-10)", async () => {
  const onComment = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)
  const props = { me: "@me:s", nameFor: (who: string) => who, onReagir: vi.fn(), onDeleteComment: vi.fn(), onComment, openByDefault: true, engagement: NO_ENGAGEMENT, directory: new Map() }
  render(<PostEngagement {...props} />)
  const box = (): HTMLInputElement => screen.getByPlaceholderText(strings.social.commentPlaceholder) as HTMLInputElement
  fireEvent.change(box(), { target: { value: "Bonito" } })
  await act(async () => void fireEvent.submit(box().closest("form")!))
  expect(box().value).toBe("Bonito")
  await act(async () => void fireEvent.submit(box().closest("form")!))
  expect(box().value).toBe("")
})

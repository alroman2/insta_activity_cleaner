import { IButtonInteractor, IElementFinder, IClicker, WaitOptions, ClickOption, ClickResult } from "@content/ports";

export class ButtonInteractor implements IButtonInteractor {
    constructor(private finder: IElementFinder, private clicker: IClicker) {}

    async findAndClickByText(q: WaitOptions, click?: ClickOption,): Promise<ClickResult> {
        const el = await this.finder.waitForOneByText(q);
        return this.clicker.click(el, click);
    }
}
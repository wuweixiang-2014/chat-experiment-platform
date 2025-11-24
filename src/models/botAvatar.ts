export interface BotAvatar {
    id: string;
    name: string;
    responseSpeed: number; // in milliseconds
    tone: 'friendly' | 'formal' | 'casual';
    avatarImageUrl: string;
}

export class BotAvatarModel {
    private avatars: BotAvatar[] = [];

    constructor(initialAvatars: BotAvatar[]) {
        this.avatars = initialAvatars;
    }

    public getAllAvatars(): BotAvatar[] {
        return this.avatars;
    }

    public getAvatarById(id: string): BotAvatar | undefined {
        return this.avatars.find(avatar => avatar.id === id);
    }

    public addAvatar(avatar: BotAvatar): void {
        this.avatars.push(avatar);
    }

    public updateAvatar(id: string, updatedAvatar: Partial<BotAvatar>): void {
        const avatarIndex = this.avatars.findIndex(avatar => avatar.id === id);
        if (avatarIndex !== -1) {
            this.avatars[avatarIndex] = { ...this.avatars[avatarIndex], ...updatedAvatar };
        }
    }

    public deleteAvatar(id: string): void {
        this.avatars = this.avatars.filter(avatar => avatar.id !== id);
    }
}
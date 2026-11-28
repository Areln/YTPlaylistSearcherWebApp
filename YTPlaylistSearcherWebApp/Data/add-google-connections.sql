CREATE TABLE IF NOT EXISTS googleconnections (
    UserId INT NOT NULL,
    Subject VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL,
    YouTubeRefreshToken TEXT NULL,
    PRIMARY KEY (UserId),
    UNIQUE KEY UX_googleconnections_Subject (Subject),
    CONSTRAINT FK_googleconnections_users FOREIGN KEY (UserId) REFERENCES users(ID) ON DELETE CASCADE
);

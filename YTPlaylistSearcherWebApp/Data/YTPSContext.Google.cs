using Microsoft.EntityFrameworkCore;
using YTPlaylistSearcherWebApp.Models;

namespace YTPlaylistSearcherWebApp.Data;

public partial class YTPSContext
{
    public DbSet<GoogleConnection> GoogleConnections => Set<GoogleConnection>();

    partial void OnModelCreatingPartial(ModelBuilder modelBuilder)
    {
        var entity = modelBuilder.Entity<GoogleConnection>();
        entity.ToTable("googleconnections");
        entity.HasKey(connection => connection.UserId);
        entity.Property(connection => connection.Subject).HasMaxLength(255);
        entity.HasIndex(connection => connection.Subject).IsUnique();
        entity.Property(connection => connection.YouTubeRefreshToken).HasColumnType("text");
        entity.HasOne<User>().WithOne().HasForeignKey<GoogleConnection>(connection => connection.UserId);
    }
}

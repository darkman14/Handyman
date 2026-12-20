namespace Handyman.Api.Domain.Entities;

public enum UserRole { Client, Worker, Admin }

/// <summary>Id equals the Supabase auth user id. One role per user.</summary>
public class User
{
    public Guid Id { get; set; }
    public string Phone { get; set; } = "";
    public UserRole Role { get; set; }
    public string Name { get; set; } = "";
    public int? HomeAreaId { get; set; }
    public int RatingSum { get; set; }
    public int RatingCount { get; set; }
    public DateTimeOffset? BlockedAt { get; set; }

    /// <summary>A new profile. Admins are never created this way. Name must already be trimmed and validated.</summary>
    public static User Register(Guid id, string phone, UserRole role, string name)
    {
        if (role == UserRole.Admin) throw new DomainException("role_not_allowed", "Admin profiles cannot be created from the app.");
        return new User { Id = id, Phone = phone, Role = role, Name = name };
    }

    public void Rename(string name) => Name = name;

    /// <summary>The first successful request sets the home neighborhood; it is never overwritten. Returns true when it was set.</summary>
    public bool SetHomeAreaIfEmpty(int areaId)
    {
        if (HomeAreaId is not null) return false;
        HomeAreaId = areaId;
        return true;
    }
}

public class WorkerProfile
{
    public Guid UserId { get; set; }
    public string Bio { get; set; } = "";
    public DateTimeOffset? ApprovedAt { get; set; }

    /// <summary>A new worker profile; it waits for approval.</summary>
    public static WorkerProfile Create(Guid userId, string bio) => new() { UserId = userId, Bio = bio };

    public void ChangeBio(string bio) => Bio = bio;

    /// <summary>The trade or area set changed: an admin has to approve again. A pending profile stays pending.</summary>
    public void SendBackToPending() => ApprovedAt = null;
}

public class WorkerTrade
{
    public Guid WorkerId { get; set; }
    public int TradeId { get; set; }
}

public class WorkerArea
{
    public Guid WorkerId { get; set; }
    public int AreaId { get; set; }
}
